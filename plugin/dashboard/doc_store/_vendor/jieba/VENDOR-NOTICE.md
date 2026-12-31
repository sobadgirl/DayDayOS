# Vendored `jieba` (slim pure-Python build)

- Upstream package: `jieba==0.42.1` (<https://github.com/fxsjy/jieba>, PyPI `jieba`)
- License: MIT License (Copyright (c) 2012-2020 Junyi Sun / fxsjy)
- Why vendored: `doc_store/file_index.py` uses `jieba.cut_for_search()` for CJK FTS5 tokenization and query planning across macOS, Windows, and Linux without requiring users to `pip install` into Hermes's managed Python environments.
- Kept files (6.1 MB total, pure Python + plain UTF-8 dictionary, zero C extensions, zero pickle models):
  - `__init__.py`
  - `_compat.py`
  - `dict.txt`
  - `finalseg/__init__.py`, `finalseg/prob_start.py`, `finalseg/prob_trans.py`, `finalseg/prob_emit.py`
- Removed unused submodules/data: `analyse/`, `posseg/`, `lac_small/`, and `finalseg/*.p`.
- Local patches:
  - Converted 3 legacy regex literals (`__init__.py` lines 44/46, `finalseg/__init__.py` line 78) to raw strings (`r"..."`) to eliminate invalid escape sequence `DeprecationWarning` / `SyntaxWarning` on Python 3.12+.
