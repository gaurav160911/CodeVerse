use crate::{Dependency, FileNode};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, Serialize)]
pub struct Cycle {
    pub id: String,
    pub files: Vec<String>,
}

/// Iterative Kosaraju traversal: detects SCCs without enumerating exponential
/// numbers of elementary cycles or putting repository depth on the call stack.
pub fn cycles(files: &[FileNode], dependencies: &[Dependency]) -> Vec<Cycle> {
    let ids: BTreeMap<_, _> = files
        .iter()
        .enumerate()
        .map(|(i, f)| (f.id.as_str(), i))
        .collect();
    let mut edges = vec![BTreeSet::new(); files.len()];
    let mut reverse = edges.clone();
    for edge in dependencies {
        if let (Some(&s), Some(&t)) = (
            ids.get(edge.source.as_str()),
            edge.target.as_deref().and_then(|t| ids.get(t)),
        ) {
            edges[s].insert(t);
            reverse[t].insert(s);
        }
    }
    let mut visited = vec![false; files.len()];
    let mut order = Vec::new();
    for start in 0..files.len() {
        if visited[start] {
            continue;
        }
        let mut stack = vec![(start, false)];
        while let Some((v, exit)) = stack.pop() {
            if exit {
                order.push(v);
                continue;
            }
            if visited[v] {
                continue;
            }
            visited[v] = true;
            stack.push((v, true));
            for &next in &edges[v] {
                if !visited[next] {
                    stack.push((next, false));
                }
            }
        }
    }
    visited.fill(false);
    let mut result = Vec::new();
    for start in order.into_iter().rev() {
        if visited[start] {
            continue;
        }
        let mut component = Vec::new();
        let mut stack = vec![start];
        visited[start] = true;
        while let Some(v) = stack.pop() {
            component.push(files[v].id.clone());
            for &next in &reverse[v] {
                if !visited[next] {
                    visited[next] = true;
                    stack.push(next);
                }
            }
        }
        component.sort();
        if component.len() > 1 || edges[start].contains(&start) {
            result.push(Cycle {
                id: format!("cycle:{}", component[0]),
                files: component,
            });
        }
    }
    result.sort_by(|a, b| a.id.cmp(&b.id));
    result
}
