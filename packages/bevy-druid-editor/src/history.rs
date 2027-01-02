//! History stores committed before/after images. Redo never reruns a generator.
use std::collections::VecDeque;

struct Entry {
    label: String,
    before: Vec<u8>,
    after: Vec<u8>,
}
impl Entry {
    fn size(&self) -> usize {
        self.before.len() + self.after.len() + self.label.len()
    }
}

#[derive(Default)]
pub(crate) struct History {
    entries: VecDeque<Entry>,
    cursor: usize,
    bytes: usize,
    pub revision: u64,
}

impl History {
    pub fn record(
        &mut self,
        label: &str,
        before: Vec<u8>,
        after: Vec<u8>,
        limits: (usize, usize),
    ) -> Result<(), String> {
        if before == after {
            return Ok(());
        }
        let entry = Entry {
            label: label.into(),
            before,
            after,
        };
        if limits.0 == 0 || entry.size() > limits.1 {
            return Err("Edit exceeds undo budget".into());
        }
        while self.entries.len() > self.cursor {
            self.bytes -= self.entries.pop_back().unwrap().size();
        }
        while self.entries.len() >= limits.0 || self.bytes + entry.size() > limits.1 {
            self.bytes -= self.entries.pop_front().unwrap().size();
        }
        self.bytes += entry.size();
        self.entries.push_back(entry);
        self.cursor = self.entries.len();
        self.revision += 1;
        Ok(())
    }
    pub fn target(&self, redo: bool) -> Result<(&[u8], usize), String> {
        if redo {
            self.entries
                .get(self.cursor)
                .map(|e| (e.after.as_slice(), self.cursor + 1))
        } else {
            self.cursor
                .checked_sub(1)
                .map(|i| (self.entries[i].before.as_slice(), i))
        }
        .ok_or_else(|| "No history in that direction".into())
    }
    pub fn restored(&mut self, cursor: usize) {
        self.cursor = cursor;
        self.revision += 1;
    }
    pub fn cursor(&self) -> usize {
        self.cursor
    }
    pub fn labels(&self) -> Vec<&str> {
        self.entries.iter().map(|e| e.label.as_str()).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn replay_and_branch() {
        let mut h = History::default();
        for n in 0..3 {
            h.record("move", vec![n], vec![n + 1], (2, 100)).unwrap();
        }
        assert_eq!(h.labels(), ["move", "move"]);
        let (bytes, i) = h.target(false).unwrap();
        assert_eq!(bytes, [2]);
        h.restored(i);
        assert_eq!(h.target(true).unwrap().0, [3]);
        assert!(h.record("big", vec![2], vec![0; 100], (2, 100)).is_err());
        h.record("noop", vec![2], vec![2], (2, 100)).unwrap();
        assert_eq!(h.target(true).unwrap().0, [3]);
        h.record("brush", vec![2], vec![5], (2, 100)).unwrap();
        assert!(h.target(true).is_err());
        assert_eq!(h.labels(), ["move", "brush"]);
        assert_eq!(h.cursor(), 2);
    }
    #[test]
    fn memory_limit_and_empty_history() {
        let mut h = History::default();
        assert!(h.target(false).is_err());
        for i in 0..100 {
            h.record("x", vec![i], vec![i + 1], (100, 9)).unwrap();
        }
        assert_eq!(h.cursor(), 3);
        assert_eq!(h.bytes, 9);
    }
}
