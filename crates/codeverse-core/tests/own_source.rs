#[test]
fn the_desktop_entrypoint_remains_parseable_by_the_shipped_tsx_grammar() {
    let source = include_str!("../../../src/App.tsx");
    let mut parser = tree_sitter::Parser::new();
    parser
        .set_language(&tree_sitter_typescript::LANGUAGE_TSX.into())
        .unwrap();
    let tree = parser.parse(source, None).unwrap();
    let mut stack = vec![tree.root_node()];
    let mut errors = vec![];
    while let Some(node) = stack.pop() {
        if node.is_error() || node.is_missing() {
            errors.push(format!(
                "{:?}: {}",
                node.start_position(),
                node.utf8_text(source.as_bytes())
                    .unwrap_or("")
                    .chars()
                    .take(150)
                    .collect::<String>()
            ));
        }
        for child in node.children(&mut node.walk()) {
            stack.push(child);
        }
    }
    assert!(errors.is_empty(), "TSX compatibility: {errors:?}");
}
