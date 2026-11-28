//! Association-protected league-phase fixtures. No club identities or results
//! enter the draw. Qualification and seeding are the caller's responsibility.
use rand::{seq::SliceRandom, Rng};

struct Draw {
    association: Vec<usize>,
    counts: Vec<Vec<u8>>,
    met: Vec<Vec<bool>>,
    rounds: usize,
    nodes: usize,
}

impl Draw {
    fn legal(&self, a: usize, b: usize) -> bool {
        a != b
            && self.association[a] != self.association[b]
            && !self.met[a][b]
            && self.counts[a][self.association[b]] < 2
            && self.counts[b][self.association[a]] < 2
    }

    fn set_pair(&mut self, a: usize, b: usize, add: bool) {
        self.met[a][b] = add;
        self.met[b][a] = add;
        if add {
            self.counts[a][self.association[b]] += 1;
            self.counts[b][self.association[a]] += 1;
        } else {
            self.counts[a][self.association[b]] -= 1;
            self.counts[b][self.association[a]] -= 1;
        }
    }

    fn feasible(&self, round: usize, paired: &[bool]) -> bool {
        (0..self.association.len()).all(|a| {
            let needed = self.rounds - round - usize::from(paired[a]);
            let mut available = vec![0usize; self.counts[a].len()];
            for b in 0..self.association.len() {
                if self.legal(a, b) {
                    available[self.association[b]] += 1;
                }
            }
            available
                .iter()
                .enumerate()
                .map(|(assoc, &n)| n.min((2 - self.counts[a][assoc]) as usize))
                .sum::<usize>()
                >= needed
        })
    }

    fn matching(
        &mut self,
        round: usize,
        paired: &mut [bool],
        pairs: &mut Vec<(usize, usize)>,
        rng: &mut impl Rng,
    ) -> bool {
        if self.nodes == 0 {
            return false;
        }
        self.nodes -= 1;
        if paired.iter().all(|p| *p) {
            return true;
        }
        let mut best: Option<(usize, Vec<usize>)> = None;
        for a in 0..paired.len() {
            if paired[a] {
                continue;
            }
            let candidates: Vec<_> = (0..paired.len())
                .filter(|&b| !paired[b] && self.legal(a, b))
                .collect();
            if candidates.is_empty() {
                return false;
            }
            if best
                .as_ref()
                .map_or(true, |(_, current)| candidates.len() < current.len())
            {
                best = Some((a, candidates));
            }
        }
        let Some((a, mut candidates)) = best else {
            return false;
        };
        candidates.shuffle(rng);
        for b in candidates {
            self.set_pair(a, b, true);
            paired[a] = true;
            paired[b] = true;
            pairs.push((a, b));
            if self.feasible(round, paired) && self.matching(round, paired, pairs, rng) {
                return true;
            }
            pairs.pop();
            paired[a] = false;
            paired[b] = false;
            self.set_pair(a, b, false);
        }
        false
    }
}

/// Eight distinct opponents, none from the same association, at most two from
/// another association, one fixture per matchday and exactly four home/four
/// away. Bounded retries fail closed: never fall back to an illegal draw.
/// Four coefficient pots and their home/away constraints are NOT modelled.
pub fn league_phase(associations: &[&str], rng: &mut impl Rng) -> Option<Vec<Vec<(usize, usize)>>> {
    let n = associations.len();
    if n != 36 || associations.iter().any(|a| a.is_empty()) {
        return None;
    }
    let mut names = Vec::new();
    let association: Vec<_> = associations
        .iter()
        .map(|a| {
            if let Some(i) = names.iter().position(|b| b == a) {
                i
            } else {
                names.push(*a);
                names.len() - 1
            }
        })
        .collect();
    for _ in 0..64 {
        let mut draw = Draw {
            association: association.clone(),
            counts: vec![vec![0; names.len()]; n],
            met: vec![vec![false; n]; n],
            rounds: 8,
            nodes: 20_000,
        };
        if !draw.feasible(0, &vec![false; n]) {
            return None;
        }
        let mut rounds = Vec::new();
        for round in 0..8 {
            let mut pairs = Vec::new();
            if !draw.matching(round, &mut vec![false; n], &mut pairs, rng) {
                break;
            }
            rounds.push(pairs);
        }
        if rounds.len() != 8 {
            continue;
        }
        // The completed graph has even degree eight. Orient its closed Euler
        // walks so every vertex has equal in/out degree, i.e. exactly 4H/4A.
        // Alternating entire rounds does not provide that guarantee.
        let mut adj = vec![Vec::new(); n];
        for (r, pairs) in rounds.iter().enumerate() {
            for (i, &(a, b)) in pairs.iter().enumerate() {
                adj[a].push((b, r, i));
                adj[b].push((a, r, i));
            }
        }
        let mut used = vec![vec![false; n / 2]; 8];
        for start in 0..n {
            let mut at = start;
            while let Some(&(next, r, i)) = adj[at].iter().find(|&&(_, r, i)| !used[r][i]) {
                used[r][i] = true;
                rounds[r][i] = (at, next);
                at = next;
            }
            debug_assert_eq!(at, start);
        }
        return Some(rounds);
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand_pcg::Pcg64Mcg;

    #[test]
    fn protected_draw_holds_across_seeds() {
        let associations: Vec<String> = [6, 6, 6, 5, 5, 3, 3, 1, 1]
            .iter()
            .enumerate()
            .flat_map(|(i, &n)| std::iter::repeat(i.to_string()).take(n))
            .collect();
        let refs: Vec<_> = associations.iter().map(String::as_str).collect();
        for seed in 0..32 {
            let result = league_phase(&refs, &mut Pcg64Mcg::new(seed | 1)).expect("feasible draw");
            let mut met = vec![vec![false; 36]; 36];
            let mut counts = vec![std::collections::HashMap::new(); 36];
            let mut home = vec![0; 36];
            for round in result {
                assert_eq!(round.len(), 18);
                let mut used = std::collections::HashSet::new();
                for (h, a) in round {
                    assert!(used.insert(h) && used.insert(a));
                    assert_ne!(refs[h], refs[a]);
                    assert!(!met[h][a]);
                    met[h][a] = true;
                    met[a][h] = true;
                    *counts[h].entry(refs[a]).or_insert(0) += 1;
                    *counts[a].entry(refs[h]).or_insert(0) += 1;
                    home[h] += 1;
                }
            }
            for i in 0..36 {
                assert_eq!(home[i], 4);
                assert_eq!(met[i].iter().filter(|&&x| x).count(), 8);
                assert!(counts[i].values().all(|&n| n <= 2));
            }
        }
    }

    #[test]
    fn impossible_association_mix_fails_closed() {
        let mut refs = vec!["A"; 16];
        refs.extend(std::iter::repeat("B").take(7));
        refs.extend(std::iter::repeat("C").take(8));
        refs.extend(std::iter::repeat("D").take(4));
        refs.push("E");
        assert!(league_phase(&refs, &mut Pcg64Mcg::new(17)).is_none());
    }
}
