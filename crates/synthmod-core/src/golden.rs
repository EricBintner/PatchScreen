//! `golden_tests[]` runner validating profile encode, stateful decode, and checksum vectors.

use serde::{Deserialize, Serialize};

use crate::hooks::{compute_checksum, format_hex_bytes, parse_hex_bytes};
use crate::profile::{Profile, ProfileError, RxContext};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GoldenDirection {
    Encode,
    Decode,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GoldenPairInput {
    pub param_id_wire: Vec<u8>,
    pub value: i32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GoldenChecksumCase {
    pub payload_hex: String,
    pub expected_checksum_hex: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct GoldenInputs {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub codec: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device_id: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub part: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub channel: Option<u8>,
    #[serde(default)]
    pub pairs: Vec<GoldenPairInput>,
    #[serde(default)]
    pub ids: Vec<Vec<u8>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub addr_4b: Option<Vec<u8>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data: Option<Vec<u8>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub checksum: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub payload_hex: Option<String>,
    #[serde(default)]
    pub cases: Vec<GoldenChecksumCase>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct GoldenContext {
    pub active_channel: Option<i32>,
    pub active_preset: Option<i32>,
    pub active_layer: Option<i32>,
}

impl From<&GoldenContext> for RxContext {
    fn from(c: &GoldenContext) -> Self {
        Self {
            active_channel: c.active_channel,
            active_preset: c.active_preset,
            active_layer: c.active_layer,
            last_ctx_ts_ms: 0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GoldenExpectedValue {
    pub param_id: String,
    pub part: u8,
    pub value: i32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GoldenTest {
    pub name: String,
    pub direction: GoldenDirection,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inputs: Option<GoldenInputs>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expected_hex: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input_hex: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub initial_context: Option<GoldenContext>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expected_context: Option<GoldenContext>,
    #[serde(default)]
    pub expected_values: Vec<GoldenExpectedValue>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GoldenFailure {
    pub name: String,
    pub reason: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct GoldenReport {
    pub total: usize,
    pub passed: usize,
    pub failures: Vec<GoldenFailure>,
}

impl GoldenReport {
    pub fn is_ok(&self) -> bool {
        self.failures.is_empty()
    }
}

/// Runs all `golden_tests[]` declared in `profile`.
pub fn run_golden_tests(profile: &Profile) -> Result<GoldenReport, ProfileError> {
    let mut report = GoldenReport {
        total: profile.golden_tests.len(),
        passed: 0,
        failures: Vec::new(),
    };

    for test in &profile.golden_tests {
        let res = match test.direction {
            GoldenDirection::Encode => run_encode_test(profile, test),
            GoldenDirection::Decode => run_decode_test(profile, test),
        };
        match res {
            Ok(()) => report.passed += 1,
            Err(reason) => report.failures.push(GoldenFailure {
                name: test.name.clone(),
                reason,
            }),
        }
    }

    Ok(report)
}

fn run_encode_test(profile: &Profile, test: &GoldenTest) -> Result<(), String> {
    let inputs = test
        .inputs
        .as_ref()
        .ok_or_else(|| "encode test missing 'inputs'".to_string())?;
    let expected_hex = test
        .expected_hex
        .as_deref()
        .ok_or_else(|| "encode test missing 'expected_hex'".to_string())?;
    let expected = parse_hex_bytes(expected_hex).map_err(|e| e.to_string())?;

    // Checksum golden test (standalone payload or multi-case list)
    if let Some(hook) = &inputs.checksum {
        if !inputs.cases.is_empty() {
            let mut got = Vec::with_capacity(inputs.cases.len());
            for case in &inputs.cases {
                let payload = parse_hex_bytes(&case.payload_hex).map_err(|e| e.to_string())?;
                let cksum = compute_checksum(hook, &payload).map_err(|e| e.to_string())?;
                let exp_ck =
                    parse_hex_bytes(&case.expected_checksum_hex).map_err(|e| e.to_string())?;
                if exp_ck != [cksum] {
                    return Err(format!(
                        "checksum case '{}' got 0x{cksum:02X}, expected {}",
                        case.payload_hex, case.expected_checksum_hex
                    ));
                }
                got.push(cksum);
            }
            if got != expected {
                return Err(format!(
                    "expected {}, got {}",
                    format_hex_bytes(&expected),
                    format_hex_bytes(&got)
                ));
            }
            return Ok(());
        }

        let payload_hex = inputs
            .payload_hex
            .as_deref()
            .ok_or_else(|| "checksum test missing payload_hex or cases".to_string())?;
        let payload = parse_hex_bytes(payload_hex).map_err(|e| e.to_string())?;
        let cksum = compute_checksum(hook, &payload).map_err(|e| e.to_string())?;

        // Support both raw 1-byte checksum expectation and full E-MU 10 04 packet expectation.
        let got = if expected.first() == Some(&0xF0) && expected.last() == Some(&0xF7) {
            let dev = inputs
                .device_id
                .unwrap_or(profile.capabilities.sysex_device_id.default);
            let mut pkt = vec![0xF0, 0x18, 0x0F, dev, 0x55, 0x10, 0x04, 0x01, 0x00];
            pkt.extend_from_slice(&payload);
            pkt.push(cksum);
            pkt.push(0xF7);
            pkt
        } else {
            vec![cksum]
        };

        if got != expected {
            return Err(format!(
                "expected {}, got {}",
                format_hex_bytes(&expected),
                format_hex_bytes(&got)
            ));
        }
        return Ok(());
    }

    // Codec encode test
    let codec_name = inputs
        .codec
        .as_deref()
        .ok_or_else(|| "encode test missing 'inputs.codec'".to_string())?;
    let device_id = inputs
        .device_id
        .unwrap_or(profile.capabilities.sysex_device_id.default);

    let got = if !inputs.pairs.is_empty() {
        let pairs: Vec<(Vec<u8>, i32)> = inputs
            .pairs
            .iter()
            .map(|p| (p.param_id_wire.clone(), p.value))
            .collect();
        profile
            .encode_param_edit_with_channel(
                codec_name,
                device_id,
                inputs.part,
                inputs.channel,
                &pairs,
            )
            .map_err(|e| e.to_string())?
    } else if !inputs.ids.is_empty() {
        profile
            .encode_param_request(codec_name, device_id, &inputs.ids)
            .map_err(|e| e.to_string())?
    } else if let (Some(addr), Some(data)) = (&inputs.addr_4b, &inputs.data) {
        profile
            .encode_addressed_sysex(codec_name, device_id, addr, data)
            .map_err(|e| e.to_string())?
    } else {
        return Err("unsupported encode test input shape".to_string());
    };

    if got != expected {
        return Err(format!(
            "expected {}, got {}",
            format_hex_bytes(&expected),
            format_hex_bytes(&got)
        ));
    }
    Ok(())
}

fn run_decode_test(profile: &Profile, test: &GoldenTest) -> Result<(), String> {
    let input_hex = test
        .input_hex
        .as_deref()
        .ok_or_else(|| "decode test missing 'input_hex'".to_string())?;
    let frame = parse_hex_bytes(input_hex).map_err(|e| e.to_string())?;
    let mut ctx = test
        .initial_context
        .as_ref()
        .map(RxContext::from)
        .unwrap_or_default();

    let report = profile
        .decode_sysex_frame(&frame, &mut ctx)
        .map_err(|e| e.to_string())?;

    if let Some(exp_ctx) = &test.expected_context {
        let exp = RxContext::from(exp_ctx);
        if report.context.active_channel != exp.active_channel
            || report.context.active_preset != exp.active_preset
            || report.context.active_layer != exp.active_layer
        {
            return Err(format!(
                "context mismatch: expected {:?}, got {:?}",
                exp_ctx, report.context
            ));
        }
    }

    if !test.expected_values.is_empty() {
        if report.values.len() != test.expected_values.len() {
            return Err(format!(
                "decoded {} values, expected {} (warnings: {:?})",
                report.values.len(),
                test.expected_values.len(),
                report.warnings
            ));
        }
        for (i, exp) in test.expected_values.iter().enumerate() {
            let got = &report.values[i];
            if got.param_id != exp.param_id || got.part != exp.part || got.value != exp.value {
                return Err(format!(
                    "value[{i}] mismatch: expected {:?}, got ({}, part={}, value={})",
                    exp, got.param_id, got.part, got.value
                ));
            }
        }
    }

    Ok(())
}
