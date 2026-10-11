// Reused historical first-party parser; exact sheet/rows and resource bounds hardened.
import { inflateRawSync } from "node:zlib";
import {
  nhcIcd10ClinicalWorkbookSheetName,
  parseDiagnosisCodeRow,
  type DiagnosisCodeItem,
} from "../../domain/nhc-clinical-workbook.js";

const CENTRAL_HEADER = 0x02014b50;
const EOCD = 0x06054b50;
const REL =
  "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}";

export class DiagnosisCodeWorkbookError extends Error {
  constructor(
    readonly code:
      | "DIAGNOSIS_WORKBOOK_INVALID"
      | "DIAGNOSIS_WORKBOOK_SHEET_MISSING"
      | "DIAGNOSIS_WORKBOOK_EMPTY"
      | "DIAGNOSIS_WORKBOOK_DUPLICATE_CODE",
    message: string,
  ) {
    super(message);
    this.name = "DiagnosisCodeWorkbookError";
  }
}

export function parseNhcIcd10ClinicalWorkbook(
  buffer: Buffer,
): DiagnosisCodeItem[] {
  const files = unzip(buffer);
  const workbook = files.get("xl/workbook.xml");
  if (!workbook) {
    throw new DiagnosisCodeWorkbookError(
      "DIAGNOSIS_WORKBOOK_INVALID",
      "缺少 workbook.xml。",
    );
  }
  const sheetPath = resolveSheetPath(workbook.toString("utf8"), files);
  const sheet = files.get(sheetPath);
  if (!sheet) {
    throw new DiagnosisCodeWorkbookError(
      "DIAGNOSIS_WORKBOOK_SHEET_MISSING",
      `未找到工作表 ${nhcIcd10ClinicalWorkbookSheetName}。`,
    );
  }
  const shared = parseSharedStrings(files.get("xl/sharedStrings.xml"));
  const rows = parseSheetRows(sheet.toString("utf8"), shared);
  if (rows.length < 2) {
    throw new DiagnosisCodeWorkbookError(
      "DIAGNOSIS_WORKBOOK_EMPTY",
      "工作表没有诊断行。",
    );
  }
  const header = rows[0] ?? [];
  if (
    header.length !== 2 ||
    header[0] !== "疾病诊断编码" ||
    header[1] !== "疾病名称"
  ) {
    throw new DiagnosisCodeWorkbookError(
      "DIAGNOSIS_WORKBOOK_INVALID",
      "工作表表头必须是「疾病诊断编码」「疾病名称」。",
    );
  }
  const items: DiagnosisCodeItem[] = [];
  const seen = new Set<string>();
  for (const [index, row] of rows.slice(1).entries()) {
    if (row.length !== 2)
      throw new DiagnosisCodeWorkbookError(
        "DIAGNOSIS_WORKBOOK_INVALID",
        "诊断行必须有两列。",
      );
    const code = row[0] ?? "";
    const display = row[1] ?? "";
    let item: DiagnosisCodeItem;
    try {
      item = parseDiagnosisCodeRow({ code, display });
    } catch {
      throw new DiagnosisCodeWorkbookError(
        "DIAGNOSIS_WORKBOOK_INVALID",
        `存在无法识别的诊断编码或名称：${code || "(empty)"}`,
      );
    }
    if (seen.has(item.code)) {
      throw new DiagnosisCodeWorkbookError(
        "DIAGNOSIS_WORKBOOK_DUPLICATE_CODE",
        "工作表存在重复编码。",
      );
    }
    seen.add(item.code);
    items.push({ ...item, sourceRow: index + 2 });
  }
  if (items.length < 1) {
    throw new DiagnosisCodeWorkbookError(
      "DIAGNOSIS_WORKBOOK_EMPTY",
      "工作表没有诊断行。",
    );
  }
  return items;
}

function resolveSheetPath(
  workbookXml: string,
  files: Map<string, Buffer>,
): string {
  const sheets = [
    ...workbookXml.matchAll(/<sheet\b([^>]*)\/>|<sheet\b([^>]*)><\/sheet>/gu),
  ];
  const parsed = sheets.map((match) => {
    const attrs = match[1] ?? match[2] ?? "";
    const name = attr(attrs, "name");
    const rid = attr(attrs, "r:id") ?? attr(attrs, `${REL}id`);
    return { name, rid };
  });
  const named = parsed.find(
    (sheet) => sheet.name === nhcIcd10ClinicalWorkbookSheetName,
  );
  if (!named?.rid) {
    throw new DiagnosisCodeWorkbookError(
      "DIAGNOSIS_WORKBOOK_SHEET_MISSING",
      `未找到工作表 ${nhcIcd10ClinicalWorkbookSheetName}。`,
    );
  }
  const rels = files.get("xl/_rels/workbook.xml.rels")?.toString("utf8") ?? "";
  const relMatch = rels.match(
    new RegExp(
      `<Relationship[^>]*Id="${escapeRegExp(named.rid)}"[^>]*Target="([^"]+)"`,
      "u",
    ),
  );
  const target = relMatch?.[1];
  if (!target || target.includes("..")) {
    throw new DiagnosisCodeWorkbookError(
      "DIAGNOSIS_WORKBOOK_SHEET_MISSING",
      "工作表关系缺失或无效。",
    );
  }
  return target.startsWith("/")
    ? target.slice(1)
    : `xl/${target.replace(/^\.\//u, "")}`;
}

function parseSharedStrings(xml: Buffer | undefined): string[] {
  if (!xml) return [];
  const text = xml.toString("utf8");
  const items: string[] = [];
  for (const block of text.split(/<si[\s>]/u).slice(1)) {
    const texts = [...block.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/gu)].map(
      (match) => decodeXml(match[1] ?? ""),
    );
    items.push(texts.join(""));
  }
  return items;
}

function parseSheetRows(xml: string, shared: readonly string[]): string[][] {
  const rows: string[][] = [];
  for (const rowXml of xml.split(/<row\b/u).slice(1)) {
    const cells: string[] = [];
    const rowNumber = Number(attr(rowXml.slice(0, rowXml.indexOf(">")), "r"));
    if (rowNumber !== rows.length + 1)
      throw new DiagnosisCodeWorkbookError(
        "DIAGNOSIS_WORKBOOK_INVALID",
        "工作表行号不连续。",
      );
    for (const cellXml of rowXml.split(/<c\b/u).slice(1)) {
      const attrs = cellXml.slice(0, cellXml.indexOf(">"));
      const reference = attr(attrs, "r");
      if (
        reference &&
        reference !== `${String.fromCharCode(65 + cells.length)}${rowNumber}`
      )
        throw new DiagnosisCodeWorkbookError(
          "DIAGNOSIS_WORKBOOK_INVALID",
          "工作表单元格位置不连续。",
        );
      const type = attr(attrs, "t");
      let value = "";
      if (type === "inlineStr") {
        const texts = [
          ...cellXml.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/gu),
        ].map((match) => decodeXml(match[1] ?? ""));
        value = texts.join("");
      } else {
        const match = cellXml.match(/<v>([^<]*)<\/v>/u);
        if (match) {
          value =
            type === "s"
              ? (shared[Number(match[1])] ?? "")
              : decodeXml(match[1] ?? "");
        }
      }
      cells.push(value);
    }
    rows.push(cells);
  }
  return rows;
}

function unzip(buffer: Buffer): Map<string, Buffer> {
  if (buffer.length < 22 || buffer.length > 16 * 1024 * 1024)
    throw new DiagnosisCodeWorkbookError(
      "DIAGNOSIS_WORKBOOK_INVALID",
      "工作簿大小无效。",
    );
  const eocd = findEocd(buffer);
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  if (count > 1000)
    throw new DiagnosisCodeWorkbookError(
      "DIAGNOSIS_WORKBOOK_INVALID",
      "工作簿文件过多。",
    );
  const files = new Map<string, Buffer>();
  let expanded = 0;
  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(offset) !== CENTRAL_HEADER) {
      throw new DiagnosisCodeWorkbookError(
        "DIAGNOSIS_WORKBOOK_INVALID",
        "不是有效的 xlsx 压缩包。",
      );
    }
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer
      .subarray(offset + 46, offset + 46 + nameLength)
      .toString("utf8")
      .replace(/\\/gu, "/");
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    if (files.has(name) || dataStart + compressedSize > buffer.length)
      throw new DiagnosisCodeWorkbookError(
        "DIAGNOSIS_WORKBOOK_INVALID",
        "压缩包文件重复或长度无效。",
      );
    const data = inflate(
      method,
      buffer.subarray(dataStart, dataStart + compressedSize),
    );
    expanded += data.length;
    if (expanded > 64 * 1024 * 1024)
      throw new DiagnosisCodeWorkbookError(
        "DIAGNOSIS_WORKBOOK_INVALID",
        "工作簿解压大小无效。",
      );
    files.set(name, data);
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

function findEocd(buffer: Buffer): number {
  for (let index = buffer.length - 22; index >= 0; index -= 1) {
    if (buffer.readUInt32LE(index) === EOCD) return index;
  }
  throw new DiagnosisCodeWorkbookError(
    "DIAGNOSIS_WORKBOOK_INVALID",
    "不是有效的 xlsx 压缩包。",
  );
}

function inflate(method: number, payload: Buffer): Buffer {
  if (method === 0) return Buffer.from(payload);
  if (method === 8)
    return inflateRawSync(payload, { maxOutputLength: 64 * 1024 * 1024 });
  throw new DiagnosisCodeWorkbookError(
    "DIAGNOSIS_WORKBOOK_INVALID",
    "xlsx 使用了不支持的压缩方式。",
  );
}

function attr(source: string, name: string): string | undefined {
  const match = source.match(
    new RegExp(`${escapeRegExp(name)}="([^"]*)"`, "u"),
  );
  return match?.[1];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/gu, "<")
    .replace(/&gt;/gu, ">")
    .replace(/&quot;/gu, '"')
    .replace(/&apos;/gu, "'")
    .replace(/&amp;/gu, "&");
}
