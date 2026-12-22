# Third-Party Notices

As verbatim or adapted code/data from permissive upstream projects is introduced, each entry is recorded below before commit per [docs/IMPLEMENTATION-PLAN.md](docs/IMPLEMENTATION-PLAN.md).

## Attribution Policy

- Allowed permissive licenses: `CC0-1.0`, `Unlicense`, `ISC`, `MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`.
- Record upstream URL, short commit SHA, SPDX identifier, copyright holder and year, destination file(s), and required license/disclaimer text (including no-endorsement clauses for `BSD-3-Clause` and non-affiliation disclaimers for `Apache-2.0`).
- Do not copy code, CSVs, or patch tables from copyleft, unlicensed, or closed-source sources.

## Attributed Components

| Component | Upstream URL | Commit | SPDX | Copyright | Destination File(s) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `eclab/edisyn` | `https://github.com/eclab/edisyn` | `d17e899` | `Apache-2.0` | Copyright 2022 Sean Luke | `profiles/emu_xl7.synth.yaml`, `profiles/emu_xl7_params.csv`, `profiles/emu_proteus2000.synth.yaml`, `profiles/roland_jv1080.synth.yaml`, `profiles/oberheim_matrix1000.synth.yaml`, `profiles/waldorf_blofeld.synth.yaml`, `profiles/sequential_prophet_rev2.synth.yaml`, `profiles/yamaha_tx81z.synth.yaml`, `crates/synthmod-core/src/hooks.rs` | Clean-room translation/adaptation of Proteus 2000/XL-7 parameter IDs, ranges, enums, 51 Z-Plane filters, 24 PatchCords (fixing `L128` duplicate `45` → `46`), `150 ms` dump upload pause, ROM-ID-preserving `0A 01` unlock footer, arithmetic-sum `emu_ones_comp_7f_skip` checksum rule, and clean-room wire protocol/offset references for JV-1080/JV-880, Matrix-1000, Blofeld, Prophet Rev2, and Yamaha 4-Op TX81Z. Not affiliated with or endorsed by Sean Luke / Edisyn. |
| `adamjansch/Proteusific` | `https://github.com/adamjansch/Proteusific` | `dd86cc6` | `MIT` | Copyright © 2020 Adam Jansch | `profiles/emu_xl7.synth.yaml`, `profiles/emu_xl7_params.csv`, `profiles/emu_proteus2000.synth.yaml`, `crates/synthmod-engine` (planned) | Clean-room reference for `0x1C` Current Setup Dump multimode table layout (incl. ID `138` `MULTIMODE_PRESET_ROM_ID`). Upstream `L67` closed-loop opcode and swapped `MIDIWord+Utilities.swift:40–57` are intentionally excluded. |
| `krevis/MIDIApps` | `https://github.com/krevis/MIDIApps` | `84d0f99` | `BSD-3-Clause` | Copyright (c) 2001-2023, Kurt Revis | `crates/synthmod-engine` (planned) | Clean-room design reference for USB-MIDI 3-byte chunk rounding (`SysExSendRequest.swift`) and SysEx send pacing (`SysExSpeedController.swift`). |
| `QutritLogic/P12-Librarian` | `https://github.com/QutritLogic/P12-Librarian` | `19a13cb` | `MIT` | Copyright (c) 2026 Daniel Sandberg | `crates/synthmod-core/src/hooks.rs`, `profiles/sequential_prophet_rev2.synth.yaml`, `crates/synthmod-engine` (planned) | Design/adaptation reference for `packed_7to8_lsb` MS-bit-stripped packing (`pack.rs`), `SysexAssembler` (ignoring interleaved `0xF8..=0xFF`), single-in-flight `request<T>()` TX retry, and `is_user()` Flash write guard. |
| `oletizi/audiocontrol` | `https://github.com/oletizi/audiocontrol` | `3917367` | `Apache-2.0` | Copyright (c) 2025 Orion Letizi | `profiles/roland_jv1080.synth.yaml` | Clean-room protocol reference for Roland JV-1080 manufacturer/model IDs (`0x41`/`0x6A`), `RQ1`/`DT1` (`0x11`/`0x12`), 4-byte addressing, and `roland_mod128_checksum` (`modules/sampler-devices/src/devices/jv1080/`). Not affiliated with, endorsed by, or sponsored by Orion Letizi / audiocontrol or Roland. |
| `endlesscoil/hapax-instruments` | `https://github.com/endlesscoil/hapax-instruments` | `fd4d9df` | `CC0-1.0` | Public Domain Dedication | `profiles/waldorf_blofeld.synth.yaml`, `profiles/sequential_prophet_rev2.synth.yaml` | Clean-room CC/NRPN/bank definition reference (`waldorf/blofeld.txt`, `sequential/prophet_rev2.txt`). |

---

## Full License Texts

### `eclab/edisyn` (`d17e899`) — Apache License, Version 2.0

```text
Copyright 2022 by Sean Luke

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
```

Non-affiliation notice: Synth Modernizer / PatchScreen is an independent project and is not affiliated with, sponsored by, or endorsed by Sean Luke or Edisyn. Full text of the Apache License, Version 2.0 is included in this repository at [LICENSE-APACHE](LICENSE-APACHE).

### `oletizi/audiocontrol` (`3917367`) — Apache License, Version 2.0

```text
Copyright (c) 2025 Orion Letizi

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
```

Non-affiliation notice: Synth Modernizer / PatchScreen is an independent project and is not affiliated with, endorsed by, or sponsored by Orion Letizi, audiocontrol, or Roland. Full text of the Apache License, Version 2.0 is included in this repository at [LICENSE-APACHE](LICENSE-APACHE).

### `endlesscoil/hapax-instruments` (`fd4d9df`) — CC0 1.0 Universal

Dedicated to the public domain under CC0 1.0 Universal (`https://creativecommons.org/publicdomain/zero/1.0/`). Recorded for provenance.

### `adamjansch/Proteusific` (`dd86cc6`) — MIT License

```text
The MIT License (MIT)

Copyright © 2020 Adam Jansch

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### `krevis/MIDIApps` (`84d0f99`) — BSD 3-Clause License

```text
Copyright (c) 2001-2023, Kurt Revis
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice, this
  list of conditions and the following disclaimer.

* Redistributions in binary form must reproduce the above copyright notice,
  this list of conditions and the following disclaimer in the documentation
  and/or other materials provided with the distribution.

* Neither the name of the copyright holder nor the names of its
  contributors may be used to endorse or promote products derived from
  this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### `QutritLogic/P12-Librarian` (`19a13cb`) — MIT License

```text
MIT License

Copyright (c) 2026 Daniel Sandberg

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
