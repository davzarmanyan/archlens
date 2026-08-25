import * as path from 'node:path';
import { Node, Project, SyntaxKind } from 'ts-morph';
import type {
  ImportKind,
  ParsedImport,
  ParseResult,
  ScanResult,
  WorkspaceProject,
} from '../types';
import { readJsonFile, relativePosix, toPosix } from '../utils/file-system';
import { Logger, logger as defaultLogger } from '../utils/logger';

/** Source extensions the parser will load and traverse. */
const SOURCE_GLOB_EXTENSIONS = 'ts,tsx,js,jsx,mjs,cjs,cts,mts';

/** Directory globs never added to the ts-morph project. */
const EXCLUDED_GLOBS: readonly string[] = [
  '!**/node_modules/**',
  '!**/dist/**',
  '!**/build/**',
  '!**/out-tsc/**',
  '!**/coverage/**',
  '!**/*.d.ts',
];

interface TsConfigLike {
  readonly compilerOptions?: {
    readonly baseUrl?: string;
    readonly paths?: Record<string, readonly string[]>;
  };
}

interface AliasBinding {
  readonly prefix: string;
  readonly projectId: string;
}

/**
 * Resolves a module specifier written in a source file to the workspace project
 * it belongs to (or `undefined` for external/`node_modules` specifiers).
 *
 * Resolution order: relative path → tsconfig path alias → workspace package
 * name. Kept as its own unit so the AST traversal stays focused on syntax.
 */
export class ProjectResolver {
  private readonly rootsByDepth: readonly { readonly rootWithSep: string; readonly id: string }[];
  private readonly byName: ReadonlyMap<string, string>;
  private readonly aliases: readonly AliasBinding[];

  constructor(projects: readonly WorkspaceProject[], aliases: readonly AliasBinding[]) {
    this.rootsByDepth = [...projects]
      .map((project) => ({
        rootWithSep: toPosixDir(project.root),
        id: project.id,
      }))
      .sort((a, b) => b.rootWithSep.length - a.rootWithSep.length);

    const byName = new Map<string, string>();
    for (const project of projects) {
      byName.set(project.name, project.id);
    }
    this.byName = byName;

    this.aliases = [...aliases].sort((a, b) => b.prefix.length - a.prefix.length);
  }

  /** Owning project id for an absolute file/directory path, if any. */
  resolveOwner(absolutePath: string): string | undefined {
    const normalized = toPosixDir(absolutePath);
    for (const entry of this.rootsByDepth) {
      if (normalized === entry.rootWithSep || normalized.startsWith(entry.rootWithSep)) {
        return entry.id;
      }
    }
    return undefined;
  }

  /**
   * Resolve a module specifier to a project id.
   *
   * @param specifier   The raw specifier text.
   * @param fromFileDir Absolute directory of the importing file.
   */
  resolveSpecifier(specifier: string, fromFileDir: string): string | undefined {
    if (specifier.length === 0) {
      return undefined;
    }

    if (specifier.startsWith('.')) {
      return this.resolveOwner(path.resolve(fromFileDir, specifier));
    }

    for (const alias of this.aliases) {
      if (specifier === alias.prefix || specifier.startsWith(`${alias.prefix}/`)) {
        return alias.projectId;
      }
    }

    const direct = this.byName.get(specifier);
    if (direct !== undefined) {
      return direct;
    }
    const slash = specifier.indexOf('/', specifier.startsWith('@') ? specifier.indexOf('/') + 1 : 0);
    if (slash > 0) {
      const scoped = this.byName.get(specifier.slice(0, slash));
      if (scoped !== undefined) {
        return scoped;
      }
    }

    return undefined;
  }
}

/**
 * The AST parser: loads every source file of the discovered projects with
 * ts-morph and extracts all cross-project imports (static, dynamic, re-export
 * and CommonJS `require`). It emits only inter-project edges; intra-project
 * imports are dropped so the graph stays at the project granularity.
 */
export class AstParser {
  private readonly log: Logger;

  constructor(log: Logger = defaultLogger) {
    this.log = log;
  }

  async parse(scan: ScanResult): Promise<ParseResult> {
    const aliases = await this.loadAliases(scan);
    const resolver = new ProjectResolver(scan.projects, aliases);

    const project = new Project({
      useInMemoryFileSystem: false,
      skipAddingFilesFromTsConfig: true,
      skipFileDependencyResolution: true,
      compilerOptions: { allowJs: true, checkJs: false },
    });

    for (const workspaceProject of scan.projects) {
      const base = workspaceProject.sourceRoot
        ? path.join(workspaceProject.root, workspaceProject.sourceRoot)
        : workspaceProject.root;
      const glob = toPosix(path.join(base, `**/*.{${SOURCE_GLOB_EXTENSIONS}}`));
      project.addSourceFilesAtPaths([glob, ...EXCLUDED_GLOBS]);
    }

    const sourceFiles = project.getSourceFiles();
    const imports: ParsedImport[] = [];

    for (const sourceFile of sourceFiles) {
      const filePath = sourceFile.getFilePath();
      const fromProjectId = resolver.resolveOwner(filePath);
      if (fromProjectId === undefined) {
        continue;
      }
      const fromDir = path.dirname(filePath);
      const sourceRelative = relativePosix(scan.workspaceRoot, filePath);

      for (const reference of extractSpecifiers(sourceFile)) {
        const toProjectId = resolver.resolveSpecifier(reference.specifier, fromDir);
        if (toProjectId === undefined || toProjectId === fromProjectId) {
          continue;
        }
        imports.push({
          fromProjectId,
          toProjectId,
          specifier: reference.specifier,
          importKind: reference.importKind,
          typeOnly: reference.typeOnly,
          sourceFile: sourceRelative,
          statementText: reference.statementText,
        });
      }
    }

    this.log.info(
      `parsed ${sourceFiles.length} source file(s), found ${imports.length} cross-project import(s)`,
    );

    return { imports, scannedFileCount: sourceFiles.length };
  }

  /** Read tsconfig `paths` aliases and bind each to its owning project. */
  private async loadAliases(scan: ScanResult): Promise<AliasBinding[]> {
    const resolver = new ProjectResolver(scan.projects, []);
    const bindings: AliasBinding[] = [];

    for (const fileName of ['tsconfig.base.json', 'tsconfig.json']) {
      const tsconfig = await readJsonFile<TsConfigLike>(
        path.join(scan.workspaceRoot, fileName),
      );
      const paths = tsconfig?.compilerOptions?.paths;
      if (paths === undefined) {
        continue;
      }
      const baseUrl = tsconfig?.compilerOptions?.baseUrl ?? '.';
      const baseAbsolute = path.resolve(scan.workspaceRoot, baseUrl);

      for (const [alias, targets] of Object.entries(paths)) {
        const target = targets[0];
        if (target === undefined) {
          continue;
        }
        const cleanTarget = target.replace(/\/\*$/, '');
        const absoluteTarget = path.resolve(baseAbsolute, cleanTarget);
        const projectId = resolver.resolveOwner(absoluteTarget);
        if (projectId !== undefined) {
          bindings.push({ prefix: alias.replace(/\/\*$/, ''), projectId });
        }
      }
    }

    return bindings;
  }
}

interface SpecifierReference {
  readonly specifier: string;
  readonly importKind: ImportKind;
  readonly typeOnly: boolean;
  readonly statementText: string;
}

/** Collect every module specifier referenced by a source file. */
function extractSpecifiers(sourceFile: import('ts-morph').SourceFile): SpecifierReference[] {
  const references: SpecifierReference[] = [];

  for (const declaration of sourceFile.getImportDeclarations()) {
    references.push({
      specifier: declaration.getModuleSpecifierValue(),
      importKind: 'static',
      typeOnly: declaration.isTypeOnly(),
      statementText: declaration.getText(),
    });
  }

  for (const declaration of sourceFile.getExportDeclarations()) {
    const specifier = declaration.getModuleSpecifierValue();
    if (specifier !== undefined) {
      references.push({
        specifier,
        importKind: 're-export',
        typeOnly: declaration.isTypeOnly(),
        statementText: declaration.getText(),
      });
    }
  }

  for (const call of sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const expression = call.getExpression();
    const isDynamicImport = expression.getKind() === SyntaxKind.ImportKeyword;
    const isRequire = Node.isIdentifier(expression) && expression.getText() === 'require';
    if (!isDynamicImport && !isRequire) {
      continue;
    }
    const literal = call.getArguments()[0]?.asKind(SyntaxKind.StringLiteral);
    if (literal === undefined) {
      continue;
    }
    references.push({
      specifier: literal.getLiteralValue(),
      importKind: isDynamicImport ? 'dynamic' : 'require',
      typeOnly: false,
      statementText: call.getText(),
    });
  }

  return references;
}

/** Normalise a path to POSIX separators with a guaranteed trailing slash. */
function toPosixDir(target: string): string {
  const posix = toPosix(target);
  return posix.endsWith('/') ? posix : `${posix}/`;
}
