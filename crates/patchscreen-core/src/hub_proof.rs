//! Hub identity proof: lets a local client check that whatever is listening on the Hub port
//! really is the Hub that owns `hub.token` *before* the client hands that token over.
//!
//! TCP ports are first-come-first-served, so "something answers on 127.0.0.1:48100" does not
//! mean "the Hub answers". The launcher (which opens a `#token=` pairing URL in the browser)
//! and the DAW bridge (which sends the token in `hello`) therefore ask the listener to prove
//! it knows the token: they send a fresh random nonce to `GET /v1/hub/proof?nonce=<hex>` and
//! expect `HMAC-SHA256(key = token, msg = "patchscreen-hub-proof-v1:" || nonce)` back. The
//! token itself never travels in either direction, and a listener that merely squats the port
//! cannot compute the answer.

use sha2::{Digest, Sha256};

/// Public (unauthenticated) endpoint that answers proof challenges.
pub const HUB_PROOF_PATH: &str = "/v1/hub/proof";
/// Shortest accepted nonce: 32 hex chars = 128 bits.
pub const PROOF_NONCE_MIN_LEN: usize = 32;
/// Longest accepted nonce.
pub const PROOF_NONCE_MAX_LEN: usize = 128;

const PROOF_CONTEXT: &[u8] = b"patchscreen-hub-proof-v1:";
const SHA256_BLOCK: usize = 64;

/// A nonce is 32..=128 ASCII hex digits. Anything else is refused so the endpoint cannot be
/// used to MAC arbitrary attacker-chosen byte strings.
pub fn is_valid_proof_nonce(nonce: &str) -> bool {
    (PROOF_NONCE_MIN_LEN..=PROOF_NONCE_MAX_LEN).contains(&nonce.len())
        && nonce.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Hex-encodes `bytes` as a proof nonce (callers supply ≥16 bytes from a CSPRNG).
pub fn proof_nonce_from_bytes(bytes: &[u8]) -> String {
    to_hex(bytes)
}

/// RFC 2104 HMAC-SHA256 over the concatenation of `parts`.
fn hmac_sha256(key: &[u8], parts: &[&[u8]]) -> [u8; 32] {
    let mut block = [0u8; SHA256_BLOCK];
    if key.len() > SHA256_BLOCK {
        block[..32].copy_from_slice(&Sha256::digest(key));
    } else {
        block[..key.len()].copy_from_slice(key);
    }
    let mut inner = Sha256::new();
    inner.update(block.map(|b| b ^ 0x36));
    for part in parts {
        inner.update(part);
    }
    let inner_digest = inner.finalize();
    let mut outer = Sha256::new();
    outer.update(block.map(|b| b ^ 0x5c));
    outer.update(inner_digest);
    outer.finalize().into()
}

fn to_hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        out.push(DIGITS[(b >> 4) as usize] as char);
        out.push(DIGITS[(b & 0x0f) as usize] as char);
    }
    out
}

/// The proof the Hub returns for `nonce`: 64 lowercase hex chars. `None` when the nonce is
/// malformed or the token is empty.
pub fn hub_proof_hex(token: &str, nonce: &str) -> Option<String> {
    if token.is_empty() || !is_valid_proof_nonce(nonce) {
        return None;
    }
    Some(to_hex(&hmac_sha256(
        token.as_bytes(),
        &[PROOF_CONTEXT, nonce.as_bytes()],
    )))
}

/// Checks a proof returned by a listener, in constant time over the proof's length.
pub fn verify_hub_proof(token: &str, nonce: &str, presented: &str) -> bool {
    let Some(expected) = hub_proof_hex(token, nonce) else {
        return false;
    };
    let presented = presented.trim().as_bytes();
    if presented.len() != expected.len() {
        return false;
    }
    let mut diff = 0u8;
    for (a, b) in expected.bytes().zip(presented.iter()) {
        diff |= a ^ b.to_ascii_lowercase();
    }
    diff == 0
}

/// Pulls the `"proof"` string out of the endpoint's JSON body (`{"proof":"<hex>"}`) without a
/// JSON dependency: the value is hex, so no escapes can occur.
pub fn extract_proof_from_json(body: &str) -> Option<&str> {
    let after_key = body.split_once("\"proof\"")?.1;
    let after_colon = after_key.trim_start().strip_prefix(':')?;
    let value = after_colon.trim_start().strip_prefix('"')?;
    let (hex, _) = value.split_once('"')?;
    (hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit())).then_some(hex)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hmac_matches_rfc4231_vectors() {
        // RFC 4231 test case 2.
        assert_eq!(
            to_hex(&hmac_sha256(b"Jefe", &[b"what do ya want ", b"for nothing?"])),
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
        // RFC 4231 test case 1 (20-byte key).
        assert_eq!(
            to_hex(&hmac_sha256(&[0x0b; 20], &[b"Hi There"])),
            "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7"
        );
        // RFC 4231 test case 6 (131-byte key, longer than the block size, is hashed first).
        assert_eq!(
            to_hex(&hmac_sha256(
                &[0xaa; 131],
                &[b"Test Using Larger Than Block-Size Key - Hash Key First"]
            )),
            "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54"
        );
    }

    #[test]
    fn proof_round_trips_and_rejects_wrong_token_nonce_or_shape() {
        let token = "a".repeat(64);
        let nonce = proof_nonce_from_bytes(&[7u8; 16]);
        assert!(is_valid_proof_nonce(&nonce));
        let proof = hub_proof_hex(&token, &nonce).expect("valid inputs produce a proof");
        assert_eq!(proof.len(), 64);
        assert!(verify_hub_proof(&token, &nonce, &proof));
        assert!(verify_hub_proof(&token, &nonce, &proof.to_ascii_uppercase()));

        // A listener that does not know the token cannot answer.
        let other = hub_proof_hex(&"b".repeat(64), &nonce).unwrap();
        assert!(!verify_hub_proof(&token, &nonce, &other));
        // A proof recorded for one nonce is useless for the next.
        let nonce2 = proof_nonce_from_bytes(&[8u8; 16]);
        assert!(!verify_hub_proof(&token, &nonce2, &proof));
        assert!(!verify_hub_proof(&token, &nonce, ""));
        assert!(!verify_hub_proof(&token, &nonce, &proof[..63]));

        // Malformed nonces and empty tokens never yield a proof.
        assert_eq!(hub_proof_hex(&token, "short"), None);
        assert_eq!(hub_proof_hex(&token, &"g".repeat(32)), None);
        assert_eq!(hub_proof_hex(&token, &"a".repeat(129)), None);
        assert_eq!(hub_proof_hex("", &nonce), None);
    }

    #[test]
    fn proof_is_extracted_from_json_body_only_when_well_formed() {
        let proof = "0123456789abcdef".repeat(4);
        let body = format!("{{\"alg\":\"hmac-sha256\",\"proof\":\"{proof}\"}}");
        assert_eq!(extract_proof_from_json(&body), Some(proof.as_str()));
        assert_eq!(extract_proof_from_json(&format!("{{\"proof\" : \"{proof}\"}}")), Some(proof.as_str()));
        assert_eq!(extract_proof_from_json("{\"proof\":\"abc\"}"), None);
        assert_eq!(extract_proof_from_json("{\"error\":\"nope\"}"), None);
        assert_eq!(extract_proof_from_json(""), None);
    }
}
