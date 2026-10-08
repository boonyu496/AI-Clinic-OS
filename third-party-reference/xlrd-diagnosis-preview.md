# xlrd for offline diagnosis XLS previews

- Upstream: https://github.com/python-excel/xlrd
- Version/tag: `2.0.1`; commit `b8d573e11ec149da695d695c81a156232b89a949` (GitHub public tag ref verified).
- Distribution: https://pypi.org/project/xlrd/2.0.1/ . Wheel SHA-256 `6a33ee89877bd9abc1158129f6e94be74e2679636b8a205b43b85206c3f0bbdd`.
- License: upstream package declares BSD; its LICENSE covers both historical contributors. No upstream source is copied into first-party code.
- Use: operator-only `parse_diagnosis_catalog.py` reads a checksum-pinned legacy BIFF `.xls`. No macros, network acquisition, clinical write or activation is performed. Not an Integration, browser or container runtime dependency.
- Cost: approximately 96 kB wheel, no added transitive dependencies. The bundled workbook tool and openpyxl read newer workbook formats; the supplied government original is a legacy CFB/BIFF file. An isolated optional reader avoids a runtime dependency or rewriting an XLS parser.
- Maintenance: PyPI also lists 2.0.2 (2025). This extraction profile uses the tested 2.0.1 decoder and pinned wheel for reproducibility; a decoder change needs repeat raw/extract-digest tests. No unrelated package upgrades are included.
- Installation remains outside dependency/runtime directories, with `--target` and `--require-hashes`; only the full expected source hash is allowed. Original dictionaries and extracted bodies remain outside git pending source-use and clinical adoption review.
