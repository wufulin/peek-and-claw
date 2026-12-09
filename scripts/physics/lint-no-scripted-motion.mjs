import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/**
 * Static No-Scripted-Motion Linter (P2-H07).
 *
 * Parses TypeScript AST for ClawPhysicsWorld.ts, ClawRig.ts, and GripAssist.ts.
 * Forbids ANY call to setLinvel / setAngvel / setTranslation / setRotation on rigid bodies
 * outside explicitly whitelisted setup/reset/restock/scenario methods so gameplay can never
 * regress to fake PD-carry or scripted velocity overrides.
 */

const TARGET_FILES = [
  'src/physics/ClawPhysicsWorld.ts',
  'src/physics/claw/ClawRig.ts',
  'src/physics/claw/GripAssist.ts',
];

const FORBIDDEN_METHODS = new Set([
  'setLinvel',
  'setAngvel',
  'setTranslation',
  'setRotation',
]);

// Methods explicitly whitelisted for setup, layout restore, live pouring, restocking, or debug scenarios
const WHITELISTED_ENCLOSING_METHODS = new Set([
  'generateSettledForSeed',
  'beginAnimatedPour',
  'stepLivePour',
  'applyLayout',
  'restockCapturedPlushies',
  'stepAirdropQueue',
  'spawnTestScenario',
  'resetPose',
  'constructor',
]);

function getEnclosingMethodName(node) {
  let cur = node.parent;
  while (cur) {
    if (
      ts.isMethodDeclaration(cur) ||
      ts.isFunctionDeclaration(cur) ||
      ts.isGetAccessorDeclaration(cur) ||
      ts.isSetAccessorDeclaration(cur)
    ) {
      if (cur.name && ts.isIdentifier(cur.name)) {
        return cur.name.text;
      }
    }
    if (ts.isConstructorDeclaration(cur)) {
      return 'constructor';
    }
    cur = cur.parent;
  }
  return '<top-level>';
}

function lintFile(relPath) {
  const absPath = path.resolve(relPath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`Missing target file for lint-no-scripted-motion: ${relPath}`);
  }
  const sourceText = fs.readFileSync(absPath, 'utf8');
  const sf = ts.createSourceFile(
    absPath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS
  );

  const violations = [];
  const whitelistedHits = [];

  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression)
    ) {
      const methodName = node.expression.name.text;
      if (FORBIDDEN_METHODS.has(methodName)) {
        const targetText = node.expression.expression.getText(sf);
        const enclosing = getEnclosingMethodName(node);
        const { line, character } = sf.getLineAndCharacterOfPosition(
          node.getStart(sf)
        );
        const entry = {
          file: relPath,
          line: line + 1,
          col: character + 1,
          enclosingMethod: enclosing,
          call: `${targetText}.${methodName}(...)`,
        };
        if (WHITELISTED_ENCLOSING_METHODS.has(enclosing)) {
          whitelistedHits.push(entry);
        } else {
          violations.push(entry);
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);
  return { violations, whitelistedHits };
}

function main() {
  const allViolations = [];
  const allWhitelisted = [];

  for (const file of TARGET_FILES) {
    const res = lintFile(file);
    allViolations.push(...res.violations);
    allWhitelisted.push(...res.whitelistedHits);
  }

  const report = {
    passed: allViolations.length === 0,
    checkedFiles: TARGET_FILES,
    whitelistedSetupCalls: allWhitelisted.length,
    violations: allViolations,
  };

  console.log('=== LINT NO-SCRIPTED-MOTION REPORT ===');
  console.log(JSON.stringify(report, null, 2));

  if (allViolations.length > 0) {
    console.error(
      `\nFAIL: Found ${allViolations.length} forbidden velocity/pose override(s) outside whitelisted setup functions!`
    );
    process.exit(1);
  }
  console.log('\nPASS: Zero scripted plush motion calls in gameplay physics!');
}

main();
