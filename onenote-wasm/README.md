# innki-onenote-wasm

Thin WebAssembly binding over [`onenote_parser`](https://github.com/msiemens/onenote.rs) for client-side OneNote import (`.one`, `.onepkg`, and OneNote for the Web `.zip` exports) in InnKI.

Frontend developers and CI builds **do not need Rust**. The prebuilt WebAssembly binary and its JS glue live in [`frontend/public/onenote/`](../frontend/public/onenote/) and are fetched lazily inside a Web Worker only when a user imports a OneNote file.

## Dependencies and PR #60 audit

Every direct dependency in `Cargo.toml` is pinned to an exact version and locked in `Cargo.lock`:

- `onenote_parser` — pinned to commit `6719e5ec23f541378e1758fa8a61d57c6f189e22` of [msiemens/onenote.rs PR #60](https://github.com/msiemens/onenote.rs/pull/60) (`anweisen/onenote.rs`, branch `feat/ink-dimensions`, based on `msiemens/onenote.rs` `master` commit `11026f2f811250eaa288529a7b8e2effb7a88766`). PR #60 exposes per-point pen pressure (ISF `NormalPressure` GUID `7307502d-f9f4-4e18-b3f2-2ce1b1a3610c`, normalized to `0.0..=1.0`), `ignore_pressure`, `raster_operation` (highlighter detection), and container scaling factors. Its full non-snapshot diff (`ink_dimensions.rs`, `stroke_properties_node.rs`, `ink.rs`, `rich_text.rs`) was reviewed: all delta accumulation uses checked `i64` arithmetic with no panics, and pressure overflows drop only the pressure channel with a warning.
- `cab = 0.6.0` — pure-Rust CAB reader for `.onepkg` archives, wrapped in `src/package.rs` with strict entry-count, per-file, and total unpacked size limits.
- `bytes = 1.11.1`, `typed-path = 0.12.3`, `serde = 1.0.228`, `serde_json = 1.0.145`, `wasm-bindgen = 0.2.130`.

## Rebuilding the WebAssembly binary

Requirements: Rust (MSRV 1.85+) with target `wasm32-unknown-unknown`, `wasm-bindgen-cli` `0.2.130`, and Binaryen `wasm-opt`.

```sh
rustup target add wasm32-unknown-unknown
cd onenote-wasm
cargo test
cargo build --target wasm32-unknown-unknown --release
wasm-bindgen --target web --no-typescript \
  --out-dir ../frontend/public/onenote \
  target/wasm32-unknown-unknown/release/innki_onenote_wasm.wasm
wasm-opt -Oz --strip-debug \
  --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext \
  ../frontend/public/onenote/innki_onenote_wasm_bg.wasm \
  -o ../frontend/public/onenote/innki_onenote_wasm_bg.wasm
```

## License

This crate (`onenote-wasm/`) and its compiled WebAssembly binary are licensed under the **Mozilla Public License 2.0** ([LICENSE](./LICENSE)), matching `onenote_parser`:

- Upstream `onenote_parser` source: <https://github.com/msiemens/onenote.rs>
- PR #60 source (`6719e5ec23f541378e1758fa8a61d57c6f189e22`): <https://github.com/anweisen/onenote.rs/tree/6719e5ec23f541378e1758fa8a61d57c6f189e22>

MPL-2.0 is a file-level weak copyleft license: only files in `onenote-wasm/` and `onenote_parser` are covered by MPL-2.0. Other dependencies (`cab`, `serde`, `serde_json`, `bytes`, `typed-path`, `wasm-bindgen`) are dual-licensed under MIT / Apache-2.0.
