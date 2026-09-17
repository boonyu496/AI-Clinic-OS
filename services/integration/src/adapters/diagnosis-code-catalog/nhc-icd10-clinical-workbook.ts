import { inflateRawSync } from "node:zlib";
import {
  nhcIcd10ClinicalWorkbookSheetName,
  parseDiagnosisCodeRow,
  type DiagnosisCodeItem,
} from "../../domain/diagnosis-code-catalog.js";

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const EOCD = 0x06054b50;
const REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}";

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
  if (header[0] !== "疾病诊断编码" || header[1] !== "疾病名称") {
    throw new DiagnosisCodeWorkbookError(
      "DIAGNOSIS_WORKBOOK_INVALID",
      "工作表表头必须是「疾病诊断编码」「疾病名称」。",
    );
  }
  const items: DiagnosisCodeItem[] = [];
  const seen = new Set<string>();
  for (const row of rows.slice(1)) {
    const code = row[0]?.trim() ?? "";
    const display = row[1]?.trim() ?? "";
    if (!code && !display) continue;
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
    items.push(item);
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
    ...workbookXml.matchAll(
      /<sheet\b([^>]*)\/>|<sheet\b([^>]*)><\/sheet>/gu,
    ),
  ];
  const parsed = sheets.map((match) => {
    const attrs = match[1] ?? match[2] ?? "";
    const name = attr(attrs, "name");
    const rid = attr(attrs, "r:id") ?? attr(attrs, `${REL}id`);
    return { name, rid };
  });
  const named =
    parsed.find((sheet) => sheet.name === nhcIcd10ClinicalWorkbookSheetName) ??
    parsed[0];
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
  const target = relMatch?.[1] ?? "worksheets/sheet1.xml";
  return target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//u, "")}`;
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
    for (const cellXml of rowXml.split(/<c\b/u).slice(1)) {
      const attrs = cellXml.slice(0, cellXml.indexOf(">"));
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
  const eocd = findEocd(buffer);
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  const files = new Map<string, Buffer>();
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
    files.set(
      name,
      inflate(method, buffer.subarray(dataStart, dataStart + compressedSize)),
    );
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
  if (method === 8) return inflateRawSync(payload);
  throw new DiagnosisCodeWorkbookError(
    "DIAGNOSIS_WORKBOOK_INVALID",
    "xlsx 使用了不支持的压缩方式。",
  );
}

function attr(source: string, name: string): string | undefined {
  const match = source.match(new RegExp(`${escapeRegExp(name)}="([^"]*)"`, "u"));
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

export function buildStoredZip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, body] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, "utf8");
    const data = Buffer.from(body, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(LOCAL_HEADER, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(CENTRAL_HEADER, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const centralStart = offset;
  const centralDir = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(EOCD, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(centralStart, 16);
  return Buffer.concat([...locals, centralDir, eocd]);
}

export function buildSyntheticNhcIcd10Workbook(
  rows: Array<{ code: string; display: string }>,
  sheetName = nhcIcd10ClinicalWorkbookSheetName,
): Buffer {
  const shared = ["疾病诊断编码", "疾病名称", ...rows.flatMap((row) => [row.code, row.display])];
  const sharedXml = `<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${shared
    .map((text) => `<si><t>${escapeXml(text)}</t></si>`)
    .join("")}</sst>`;
  const sheetRows = [
    `<row r="1"><c t="s"><v>0</v></c><c t="s"><v>1</v></c></row>`,
    ...rows.map(
      (_row, index) =>
        `<row r="${index + 2}"><c t="s"><v>${2 + index * 2}</v></c><c t="s"><v>${3 + index * 2}</v></c></row>`,
    ),
  ];
  return buildStoredZip({
    "xl/workbook.xml": `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escapeXml(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/sharedStrings.xml": sharedXml,
    "xl/worksheets/sheet1.xml": `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows.join("")}</sheetData></worksheet>`,
  });
}

function escapeXml(value: string): string {
  return value
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}
