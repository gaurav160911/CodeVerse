'use strict';
// Only bundled compiler code executes. All project reads use the supplied virtual manifest.
const ts = require('./typescript.cjs');
const fs = require('node:fs');
const path = require('node:path').posix;
const crypto = require('node:crypto');
const MAX_INPUT = 36 * 1024 * 1024;
let bytes = 0;
const chunks = [];
process.stdin.on('data', (chunk) => {
  bytes += chunk.length;
  if (bytes > MAX_INPUT) {
    process.stderr.write('Semantic input limit exceeded');
    process.exit(2);
  }
  chunks.push(chunk);
});
process.stdin.on('end', () => {
  try {
    process.stdout.write(
      JSON.stringify(analyze(JSON.parse(Buffer.concat(chunks).toString('utf8')))),
    );
  } catch (error) {
    process.stderr.write(String(error.message).slice(0, 1000));
    process.exitCode = 2;
  }
});

function analyze(input) {
  if (
    input.schemaVersion !== 1 ||
    typeof input.snapshotId !== 'string' ||
    !Array.isArray(input.files) ||
    input.files.length > 2000
  )
    throw Error('Invalid semantic input');
  const safe = (id) =>
    typeof id === 'string' &&
    id.length <= 1024 &&
    !id.includes('\\') &&
    !id.includes(':') &&
    !id.startsWith('/') &&
    id.split('/').every((p) => p && p !== '.' && p !== '..');
  const sources = new Map();
  let sourceBytes = 0;
  for (const file of input.files) {
    if (
      !safe(file.id) ||
      typeof file.content !== 'string' ||
      sources.has('/repo/' + file.id) ||
      Buffer.byteLength(file.content) > 1048576
    )
      throw Error('Invalid source manifest');
    sourceBytes += Buffer.byteLength(file.content);
    sources.set('/repo/' + file.id, file.content);
  }
  if (sourceBytes > 32 * 1024 * 1024) throw Error('Semantic source budget exceeded');
  const configEntries = Object.entries(input.configs ?? {});
  if (configEntries.length > 128) throw Error('Semantic config budget exceeded');
  for (const [id, text] of configEntries) {
    if (!safe(id) || typeof text !== 'string' || Buffer.byteLength(text) > 65536)
      throw Error('Invalid config manifest');
    sources.set('/repo/' + id, text);
  }
  const projectFiles = [...sources.keys()].filter((file) => !file.endsWith('.json')).sort();
  const allowed = new Set(projectFiles);
  for (const name of fs.readdirSync(__dirname + '/lib'))
    if (/^lib[\w.]*\.d\.ts$/.test(name))
      sources.set('/lib/' + name, fs.readFileSync(__dirname + '/lib/' + name, 'utf8'));
  const clean = (file) => (file.startsWith('/repo/') ? file.slice(6) : null);
  const symbols = [],
    relations = [],
    modules = [],
    exports = [],
    diagnostics = [];
  let truncated = false;
  const diagnosticKeys = new Set();
  function diagnostic(d) {
    const item = {
      file: d.file ? clean(d.file.fileName) : null,
      line:
        d.file && d.start !== undefined
          ? d.file.getLineAndCharacterOfPosition(d.start).line + 1
          : null,
      code: d.code,
      message: ts
        .flattenDiagnosticMessageText(d.messageText, ' ')
        .replaceAll('/repo/', '')
        .replaceAll('/lib/', 'standard-library/')
        .slice(0, 1000),
    };
    const key = JSON.stringify(item);
    if (diagnosticKeys.has(key)) return;
    diagnosticKeys.add(key);
    if (diagnostics.length < 200) diagnostics.push(item);
    else truncated = true;
  }
  const configHost = {
    useCaseSensitiveFileNames: true,
    fileExists: (f) => sources.has(path.normalize(f)),
    readFile: (f) => sources.get(path.normalize(f)),
    readDirectory: (root) => projectFiles.filter((f) => f.startsWith(root + '/')),
    directoryExists: (dir) => [...sources.keys()].some((f) => f.startsWith(dir + '/')),
    getCurrentDirectory: () => '/repo',
    onUnRecoverableConfigFileDiagnostic: diagnostic,
  };
  const groups = new Map();
  for (const file of projectFiles) {
    let dir = path.dirname(file),
      config = null;
    while (dir === '/repo' || dir.startsWith('/repo/')) {
      config = ['tsconfig.json', 'jsconfig.json']
        .map((name) => dir + '/' + name)
        .find((name) => sources.has(name));
      if (config || dir === '/repo') break;
      dir = path.dirname(dir);
    }
    const key = config ?? '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(file);
  }
  const idFor = (node) => {
    if (
      node &&
      (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
      ts.isVariableDeclaration(node.parent)
    )
      node = node.parent;
    if (node && ts.isConstructorDeclaration(node)) node = node.parent;
    const f = node?.getSourceFile();
    const file = f && clean(f.fileName);
    return file ? `${input.snapshotId}:${file}:${node.getStart(f)}:${node.kind}` : null;
  };
  const position = (node) => {
    const sf = node.getSourceFile();
    const a = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    const b = sf.getLineAndCharacterOfPosition(node.end);
    return {
      file: clean(sf.fileName),
      line: a.line + 1,
      column: a.character + 1,
      endLine: b.line + 1,
      endColumn: b.character + 1,
    };
  };
  const declarations = (node) =>
    (ts.isFunctionDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isEnumDeclaration(node) ||
      ts.isVariableDeclaration(node) ||
      ts.isMethodSignature(node)) &&
    ((node.name && ts.isIdentifier(node.name)) ||
      !!(ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Default));
  const declarationIds = new Set();
  if (groups.size > 1)
    diagnostic({
      code: 90001,
      messageText:
        'Multiple compiler configurations were analyzed; shared imported files can have ambiguous project attribution.',
    });
  for (const [config, roots] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    let options = {};
    if (config) {
      const parsed = ts.getParsedCommandLineOfConfigFile(config, {}, configHost);
      if (parsed) {
        if (parsed.projectReferences?.length)
          diagnostic({
            code: 90002,
            messageText:
              'Project references require explicit project attribution and are outside this semantic adapter scope.',
          });
        options = parsed.options;
        parsed.errors.forEach(diagnostic);
      }
    }
    options = {
      ...options,
      noEmit: true,
      allowJs: true,
      checkJs: true,
      skipLibCheck: true,
      incremental: false,
      composite: false,
      plugins: [],
      types: [],
      typeRoots: [],
      target: options.target ?? ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      allowImportingTsExtensions: true,
    };
    // This host never delegates project/config reads to ts.sys or an on-disk project.
    const host = {
      ...configHost,
      useCaseSensitiveFileNames: () => true,
      getDirectories: () => [],
      getSourceFile: (file, languageVersion) => {
        const content = sources.get(path.normalize(file));
        return content === undefined
          ? undefined
          : ts.createSourceFile(file, content, languageVersion, true);
      },
      getDefaultLibFileName: () => '/lib/' + ts.getDefaultLibFileName(options),
      writeFile: () => {
        throw Error('Compiler writes forbidden');
      },
      getCanonicalFileName: (f) => f,
      getNewLine: () => '\n',
      realpath: (f) => path.normalize(f),
    };
    const program = ts.createProgram(roots, options, host),
      checker = program.getTypeChecker();
    program.getOptionsDiagnostics().forEach(diagnostic);
    program.getSyntacticDiagnostics().forEach(diagnostic);
    program.getSemanticDiagnostics().forEach(diagnostic);
    const ownFiles = program.getSourceFiles().filter((sf) => allowed.has(sf.fileName));
    function original(symbol) {
      if (!symbol) return null;
      if (symbol.flags & ts.SymbolFlags.Alias) {
        try {
          return checker.getAliasedSymbol(symbol);
        } catch {
          return null;
        }
      }
      return symbol;
    }
    function declaration(symbol) {
      symbol = original(symbol);
      return symbol?.valueDeclaration ?? symbol?.declarations?.[0];
    }
    function collect(node) {
      if (declarations(node)) {
        const id = idFor(node);
        if (!declarationIds.has(id)) {
          if (symbols.length >= 10000) truncated = true;
          else {
            const symbol = node.name ? checker.getSymbolAtLocation(node.name) : null;
            const type =
              symbol &&
              symbol.flags &
                (ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias | ts.SymbolFlags.Class)
                ? checker.getDeclaredTypeOfSymbol(symbol)
                : symbol
                  ? checker.getTypeOfSymbolAtLocation(symbol, node)
                  : checker.getTypeAtLocation(node);
            const signature = checker
              .typeToString(type, node, ts.TypeFormatFlags.NoTruncation)
              .replaceAll('/repo/', '');
            if (signature.length > 2000) truncated = true;
            symbols.push({
              id,
              name: node.name?.text ?? 'default',
              kind: ts.SyntaxKind[node.kind],
              ...position(node),
              signature: signature.slice(0, 2000),
              resolution: 'compiler-resolved',
            });
            declarationIds.add(id);
          }
        }
      }
      ts.forEachChild(node, collect);
    }
    ownFiles.forEach((sf) => collect(sf));
    function containing(node) {
      for (let p = node.parent; p; p = p.parent) if (declarationIds.has(idFor(p))) return idFor(p);
      return null;
    }
    function isType(node) {
      for (let p = node; p; p = p.parent) {
        if (
          ts.isTypeNode(p) ||
          (ts.isImportClause(p) && p.isTypeOnly) ||
          (ts.isImportSpecifier(p) && p.isTypeOnly)
        )
          return true;
        if (ts.isStatement(p)) break;
      }
      return false;
    }
    function pushRelation(node, kind, target, status, reason) {
      if (relations.length >= 50000) {
        truncated = true;
        return;
      }
      relations.push({
        source: containing(node),
        target,
        kind,
        resolution: status,
        reason,
        ...position(node),
        typeOnly: isType(node),
      });
    }
    function visit(node) {
      if (ts.isIdentifier(node) && !(node.parent.name === node && declarations(node.parent))) {
        const target = idFor(declaration(checker.getSymbolAtLocation(node)));
        if (target && declarationIds.has(target))
          pushRelation(node, 'reference', target, 'compiler-resolved', null);
      }
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        const signature = checker.getResolvedSignature(node);
        let decl = signature?.declaration;
        if (!decl && ts.isNewExpression(node)) {
          const candidate = declaration(checker.getSymbolAtLocation(node.expression));
          if (candidate && ts.isClassDeclaration(candidate)) decl = candidate;
        }
        const target = idFor(decl);
        const dynamic =
          ts.isElementAccessExpression(node.expression) ||
          (ts.isPropertyAccessExpression(node.expression) &&
            (!decl ||
              ts.isMethodSignature(decl) ||
              ts.isPropertySignature(decl) ||
              (ts.isMethodDeclaration(decl) &&
                !(ts.getCombinedModifierFlags(decl) & ts.ModifierFlags.Static))));
        const known = target && declarationIds.has(target);
        pushRelation(
          node,
          ts.isNewExpression(node) ? 'construct' : 'call',
          known ? target : null,
          known && !dynamic ? 'compiler-resolved' : known ? 'candidate' : 'unresolved',
          dynamic
            ? 'Dispatch may choose a runtime implementation'
            : known
              ? null
              : 'Target declaration is outside the approved symbol manifest or unavailable',
        );
      }
      let specifier,
        syntax,
        typeOnly = false;
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
        specifier = node.moduleSpecifier;
        syntax = ts.isExportDeclaration(node) ? 'reexport' : 'import';
        typeOnly = !!node.isTypeOnly || !!node.importClause?.isTypeOnly;
      } else if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
      ) {
        specifier = node.arguments[0];
        syntax =
          node.expression.kind === ts.SyntaxKind.ImportKeyword ? 'dynamic-import' : 'require';
      }
      if (syntax) {
        const literal = specifier && ts.isStringLiteralLike(specifier);
        const shadowed =
          syntax === 'require' &&
          checker
            .getSymbolAtLocation(node.expression)
            ?.declarations?.some(
              (d) =>
                (ts.isVariableDeclaration(d) || ts.isFunctionDeclaration(d) || ts.isParameter(d)) &&
                allowed.has(d.getSourceFile().fileName),
            );
        const resolved =
          literal && !shadowed
            ? ts.resolveModuleName(specifier.text, node.getSourceFile().fileName, options, host)
                .resolvedModule
            : null;
        const target = resolved && clean(resolved.resolvedFileName);
        if (modules.length < 50000)
          modules.push({
            source: clean(node.getSourceFile().fileName),
            target: target && allowed.has('/repo/' + target) ? target : null,
            specifier: literal ? specifier.text : null,
            syntax,
            typeOnly,
            resolution:
              target && allowed.has('/repo/' + target) ? 'compiler-resolved' : 'unresolved',
            reason: literal
              ? shadowed
                ? 'require is shadowed by a local binding'
                : target
                  ? null
                  : 'Module is outside approved source/config coverage'
              : 'Computed module expression',
            ...position(node),
          });
        else truncated = true;
      }
      ts.forEachChild(node, visit);
    }
    ownFiles.forEach((sf) => visit(sf));
    function apiSignature(symbol, decl, sf) {
      const flags = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.InTypeAlias;
      const value = checker.getTypeOfSymbolAtLocation(symbol, decl ?? sf);
      const declared =
        symbol.flags & (ts.SymbolFlags.Class | ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias)
          ? checker.getDeclaredTypeOfSymbol(symbol)
          : value;
      const properties = (type) =>
        type.flags & ts.TypeFlags.Object && !checker.isArrayType(type) && !checker.isTupleType(type)
          ? type.getProperties()
          : [];
      const describe = (type) => ({
        text: checker.typeToString(type, decl ?? sf, flags),
        calls: type.getCallSignatures().map((s) => checker.signatureToString(s, decl ?? sf, flags)),
        constructs: type
          .getConstructSignatures()
          .map((s) => checker.signatureToString(s, decl ?? sf, flags)),
        properties: properties(type)
          .slice(0, 200)
          .filter(
            (p) =>
              !p.declarations?.some(
                (d) =>
                  (ts.getCombinedModifierFlags(d) &
                    (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) !==
                  0,
              ),
          )
          .map((p) => ({
            name: p.name,
            optional: !!(p.flags & ts.SymbolFlags.Optional),
            readonly: !!p.declarations?.some(
              (d) => ts.getCombinedModifierFlags(d) & ts.ModifierFlags.Readonly,
            ),
            type: checker.typeToString(
              checker.getTypeOfSymbolAtLocation(p, p.valueDeclaration ?? p.declarations?.[0] ?? sf),
              decl ?? sf,
              flags,
            ),
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      });
      const signature = JSON.stringify({
        value: describe(value),
        declared: describe(declared),
      }).replaceAll('/repo/', '');
      if (
        signature.length > 8000 ||
        properties(value).length > 200 ||
        properties(declared).length > 200
      )
        truncated = true;
      return signature.slice(0, 8000);
    }
    for (const sf of ownFiles) {
      const mod = checker.getSymbolAtLocation(sf);
      if (!mod) continue;
      for (const exp of checker.getExportsOfModule(mod)) {
        const decl = declaration(exp),
          target = idFor(decl),
          type = checker.getTypeOfSymbolAtLocation(original(exp), decl ?? sf);
        const item = {
          file: clean(sf.fileName),
          name: exp.name,
          target: target && declarationIds.has(target) ? target : null,
          signature: apiSignature(original(exp), decl, sf),
          ...(decl && position(decl)),
          exportFile: clean(sf.fileName),
        };
        if (exports.length < 10000) exports.push(item);
        else truncated = true;
      }
    }
  }
  const unique = (items) =>
    [...new Map(items.map((item) => [JSON.stringify(item), item])).values()].sort((a, b) =>
      JSON.stringify(a).localeCompare(JSON.stringify(b)),
    );
  const unresolvedModules = modules.filter((m) => m.resolution === 'unresolved').length;
  const unresolvedRelations = relations.filter((m) => m.resolution === 'unresolved').length;
  const limitations = [
    'Static compiler binding is not runtime dispatch or type-correctness proof.',
    'External packages, generated code and project references outside the approved manifest are unavailable.',
    'Configuration is read as data; project plugins and scripts never execute.',
    'Symbols/relations are snapshot scoped; signature differences are candidate compatibility changes.',
  ];
  return {
    schemaVersion: 1,
    engine: { name: 'typescript', version: ts.version },
    snapshotId: input.snapshotId,
    configFingerprint: crypto
      .createHash('sha256')
      .update(JSON.stringify(configEntries.sort(([a], [b]) => a.localeCompare(b))))
      .digest('hex'),
    status:
      diagnostics.length || unresolvedModules || unresolvedRelations || truncated
        ? 'incomplete'
        : 'complete',
    symbols: unique(symbols),
    relations: unique(relations),
    modules: unique(modules),
    exports: unique(exports),
    diagnostics,
    coverage: { files: projectFiles.length, unresolvedModules, unresolvedRelations, truncated },
    limitations,
  };
}
