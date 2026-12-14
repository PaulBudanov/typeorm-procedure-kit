import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const testsWorkflowPath = fileURLToPath(
  new URL('../../.github/workflows/tests.yml', import.meta.url)
);
const integrationTestsDirectory = fileURLToPath(
  new URL('../integration/', import.meta.url)
);

describe('unified CI workflow', (): void => {
  it('runs every consumer scenario on every supported Node.js version', async (): Promise<void> => {
    const workflow = await readFile(testsWorkflowPath, 'utf8');
    const consumerJob = workflow.match(
      /^ {2}package-consumer:\n([\s\S]*?)(?=^ {2}[\w-]+:\n)/m
    )?.[1];
    if (!consumerJob) throw new Error('Package consumer job is missing');
    const scenarios = consumerJob.match(/scenario:\s*\[([^\]]+)\]/u)?.[1];

    expect(workflow).toMatch(/^name: CI$/m);
    expect(consumerJob).toMatch(/node-version:\s*\[\s*20,\s*22,\s*24\s*\]/u);
    expect(
      scenarios
        ?.trim()
        .replace(/,$/u, '')
        .split(/\s*,\s*/u)
    ).toEqual([
      'vendor-neutral',
      'postgres',
      'postgres-min',
      'oracle',
      'nest10',
      'nest11',
      'nest12-min',
      'nest12',
    ]);
    expect(consumerJob).not.toMatch(/^\s*exclude:/m);
    const setupNode = consumerJob
      .split(/^ {6}- /m)
      .find((step) => step.includes('uses: actions/setup-node@'));
    expect(setupNode).toContain('node-version: ${{ matrix.node-version }}');
    expect(consumerJob).toContain(
      'name: Tarball consumer — Node ${{ matrix.node-version }} — ${{ matrix.scenario }}'
    );
    expect(consumerJob).toContain(
      'PROCEDURE_KIT_CONSUMER_SCENARIO: ${{ matrix.scenario }}'
    );
    expect(consumerJob).toContain('run: npm run check:package-consumer');
    const ciJob = workflow.split('\n  ci:\n')[1];
    expect(ciJob).toContain('      - package-consumer');
    expect(ciJob).toContain(
      'CONSUMER_RESULT: ${{ needs.package-consumer.result }}'
    );
    expect(ciJob).toMatch(
      /for result in .*"\$CONSUMER_RESULT".*; do\s+test "\$result" = 'success'/u
    );
  });

  it('keeps security, dependency, integration, and Oracle Thick gates together', async (): Promise<void> => {
    const workflow = await readFile(testsWorkflowPath, 'utf8');

    expect(workflow).toMatch(/^ {2}codeql:/m);
    expect(workflow).toMatch(/^ {2}dependency-audit:/m);
    expect(workflow).toMatch(/^ {2}dependency-review:/m);
    expect(workflow).toMatch(/^ {2}integration:/m);
    expect(workflow).toMatch(/^ {2}oracle-thick:/m);
    expect(workflow).toContain("if: github.event_name == 'pull_request'");
    expect(workflow).toMatch(/^ {2}ci:\n {4}name: CI$/m);
  });

  it('runs every Oracle integration suite in Thick mode on dispatch with CQN privileges', async (): Promise<void> => {
    const [workflow, integrationFiles] = await Promise.all([
      readFile(testsWorkflowPath, 'utf8'),
      readdir(integrationTestsDirectory),
    ]);
    const thickJob = workflow.match(
      /^ {2}oracle-thick:\n([\s\S]*?)(?=^ {2}[\w-]+:\n)/m
    )?.[1];
    if (!thickJob) throw new Error('Oracle Thick workflow job is missing');

    expect(workflow).toMatch(/^ {2}workflow_dispatch:$/m);
    expect(thickJob).toContain(
      "if: (github.event_name == 'push' && github.ref == 'refs/heads/release') || github.event_name == 'workflow_dispatch'"
    );
    expect(thickJob).toContain('ALTER SESSION SET CONTAINER=FREEPDB1;');
    expect(thickJob).toContain('GRANT CHANGE NOTIFICATION TO typeorm;');
    expect(thickJob).toContain('GRANT SELECT ON SYS.V_$SESSION TO typeorm;');
    expect(thickJob).toContain('GRANT ALTER SYSTEM TO typeorm;');
    expect(thickJob).toContain("ORACLE_CQN_ENABLE_SESSION_KILL: '1'");

    const runStep = thickJob.split(
      'name: Run Oracle Thick integration tests'
    )[1];
    if (!runStep)
      throw new Error('Oracle Thick integration command is missing');

    const oracleFiles = integrationFiles.filter((file) =>
      /^oracle.*\.integration\.test\.ts$/u.test(file)
    );
    expect(oracleFiles).not.toHaveLength(0);
    const thickSuites = Array.from(
      runStep.matchAll(
        /\btest\/integration\/(oracle[\w.-]*\.integration\.test\.ts)\b/g
      ),
      ([, file]) => file
    );
    expect(thickSuites).toEqual(expect.arrayContaining(oracleFiles));
  });

  it('requires Thick success on dispatch and release pushes, and a skip on pull requests', async (): Promise<void> => {
    const workflow = await readFile(testsWorkflowPath, 'utf8');
    const aggregateJob = workflow.split(
      'name: Require every applicable check'
    )[1];
    if (!aggregateJob) throw new Error('CI result check is missing');

    expect(aggregateJob).toContain(`
          if [ "$GITHUB_EVENT_NAME" = 'pull_request' ]; then
            test "$REVIEW_RESULT" = 'success'
          else
            test "$REVIEW_RESULT" = 'skipped'
          fi
`);
    expect(aggregateJob).toContain(`
          if [ "$GITHUB_EVENT_NAME" = 'workflow_dispatch' ] ||
             { [ "$GITHUB_EVENT_NAME" = 'push' ] && [ "$GITHUB_REF" = 'refs/heads/release' ]; }; then
            test "$ORACLE_THICK_RESULT" = 'success'
          else
            test "$ORACLE_THICK_RESULT" = 'skipped'
          fi
`);
  });
});
