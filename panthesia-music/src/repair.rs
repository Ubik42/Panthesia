//! Tolerant reading of damaged Standard MIDI Files.
//!
//! Some old files (for example exported by PsmPlayer) carry channel-message data bytes above 127,
//! such as `B0 07 FF` (volume 255). The parser stops reading a track at such a byte, so every
//! later note is lost and the file looks empty. Like tolerant readers (mido's `clip`), these
//! bytes are clamped to 127 before parsing; the file itself is never changed.

/// A copy of `bytes` with out-of-range data bytes clamped, or `None` when nothing needs repair
/// (or the chunk structure is not one this repair understands).
pub(crate) fn clamp_data_bytes(bytes: &[u8]) -> Option<Vec<u8>> {
    if bytes.len() < 14 || &bytes[..4] != b"MThd" {
        return None;
    }
    let mut out = bytes.to_vec();
    let mut changed = false;
    let mut at = 8 + u32::from_be_bytes(bytes[4..8].try_into().ok()?) as usize;
    while at + 8 <= bytes.len() {
        let length = u32::from_be_bytes(bytes[at + 4..at + 8].try_into().ok()?) as usize;
        let start = at + 8;
        let end = start.checked_add(length)?.min(bytes.len());
        if &bytes[at..at + 4] == b"MTrk" {
            changed |= clamp_track(&mut out[start..end]);
        }
        at = start.checked_add(length)?;
    }
    changed.then_some(out)
}

/// Walks one track's events; returns whether any data byte was clamped.
fn clamp_track(track: &mut [u8]) -> bool {
    let mut i = 0;
    let mut running: Option<u8> = None;
    let mut changed = false;
    let varlen = |track: &[u8], i: &mut usize| -> Option<usize> {
        let mut value = 0usize;
        for _ in 0..4 {
            let byte = *track.get(*i)?;
            *i += 1;
            value = (value << 7) | usize::from(byte & 0x7F);
            if byte & 0x80 == 0 {
                return Some(value);
            }
        }
        None
    };
    while i < track.len() {
        // Delta time.
        if varlen(track, &mut i).is_none() {
            break;
        }
        let Some(&first) = track.get(i) else { break };
        let status = if first & 0x80 != 0 {
            i += 1;
            first
        } else if let Some(status) = running {
            status
        } else {
            break;
        };
        match status {
            0xFF => {
                // Meta: type, length, data.
                running = None;
                i += 1;
                let Some(length) = varlen(track, &mut i) else { break };
                i += length;
            }
            0xF0 | 0xF7 => {
                running = None;
                let Some(length) = varlen(track, &mut i) else { break };
                i += length;
            }
            0x80..=0xEF => {
                running = Some(status);
                let count = if matches!(status & 0xF0, 0xC0 | 0xD0) { 1 } else { 2 };
                for _ in 0..count {
                    let Some(byte) = track.get_mut(i) else { return changed };
                    if *byte & 0x80 != 0 {
                        *byte = 0x7F;
                        changed = true;
                    }
                    i += 1;
                }
            }
            _ => break,
        }
    }
    changed
}

