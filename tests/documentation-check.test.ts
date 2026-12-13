import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  auditMarkdown,
  auditAgentContract,
  auditAgentPullRequest,
  CURRENT_DOCUMENTS,
  checkDocumentation,
  documentedPnpmCommands,
  localMarkdownLinks,
} from '../scripts/check-documentation.mts';

function withFixture(run: (root: string) => void): void {
  const root = mkdtempSync(path.join(tmpdir(), 'voxnelo-docs-check-'));
  try {
    mkdirSync(path.join(root, 'docs'), { recursive: true });
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({
      scripts: { typecheck: 'tsc --noEmit', 'content:audio:verify': 'node check.mts' },
    }));
    writeFileSync(path.join(root, 'docs', 'existing file.md'), '# Example\n');
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('documentation link and command validation', () => {
  it('does not scan maintained Markdown entrypoints more than once', () => {
    expect(CURRENT_DOCUMENTS.length).toBe(new Set(CURRENT_DOCUMENTS).size);
    expect(CURRENT_DOCUMENTS).toContain('docs/DEVELOPMENT.md');
  });

  it('keeps current release, privacy, security and audit documents in the required scan', () => {
    for (const file of [
      'CHANGELOG.md',
      'SECURITY.md',
      'docs/PRIVACY.md',
      'docs/design/V3-DICTATION-FIRST-UX-2026-11-23.md',
      'docs/design/V3-VISUAL-PRODUCTION-SPEC.md',
      'docs/engineering/UI-ACCESSIBILITY-AUDIT-2026-11-16.md',
      'docs/release/V1.0.4-PHYSICAL-DEVICE-EVIDENCE.md',
      'docs/release/V1.0.4-REGISTRY-AUDIT.md',
      'docs/release/V1.0.4-REVIEW-ARTIFACT-HANDOFF-2026-11-24.md',
      'docs/engineering/MOONSHINE-PRIVATE-LICENSE-TEXT-REVIEW-2026-11-24.md',
      'docs/engineering/MOONSHINE-VERSION-MIGRATION-DECISION-2026-11-24.md',
      'docs/engineering/MOONSHINE-V1.0.4-LICENSE-EVIDENCE.md',
      'docs/engineering/MOONSHINE-V1.0.4-PROVENANCE-AND-NOTICES-2026-11-23.md',
      'docs/engineering/MOONSHINE-UPSTREAM-EVIDENCE-REQUEST-2026-11-23.md',
      'docs/release-notes/v1.0.4.md',
      'docs/engineering/ASR-PUBLIC-RELEASE-GATE.md',
      'docs/engineering/TECH-DEBT-2026-11-16.md',
      'docs/engineering/V0.1-CONTENT-REVIEW.md',
      'docs/audits/2026-11-22-MODULE-REACHABILITY.md',
    ]) {
      expect(CURRENT_DOCUMENTS).toContain(file);
    }
  });

  it('checks maintained installation, public-release, contributor and distribution guides', () => {
    for (const file of [
      'AGENTS.md',
      '.github/PULL_REQUEST_TEMPLATE.md',
      'docs/deployment/GITHUB-PAGES-WEB-PREVIEW.md',
      'docs/engineering/MOONSHINE-LINUX-INSTALLATION.md',
      'docs/engineering/MOONSHINE-CROSS-PLATFORM-PILOT.md',
      'docs/engineering/MOONSHINE-DEPENDENCY-EVIDENCE-2026-11-22.md',
      'docs/engineering/GITHUB-RELEASE-DRAFT.md',
      'docs/engineering/STABLE-RELEASE-READINESS.md',
      'docs/engineering/SIGNED-CANDIDATE-SETUP.md',
      'docs/support/POP-OS-24-ENGLISH-TTS.md',
      'docs/release/UNSIGNED-V1-OWNER-DECISION.md',
      'docs/release-notes/v1.0.3.md',
    ]) expect(CURRENT_DOCUMENTS).toContain(file);
  });

  it('separates the public release from the unpublished source candidate in critical docs', () => {
    const privacy = readFileSync(path.resolve('docs/PRIVACY.md'), 'utf8');
    const release = readFileSync(path.resolve('docs/release-notes/v1.0.4.md'), 'utf8');
    const changelog = readFileSync(path.resolve('CHANGELOG.md'), 'utf8');
    expect(privacy).toContain('公开 v1.0.3');
    expect(privacy).toContain('未发布 v1.0.4');
    expect(privacy).toContain('未加密 JSON');
    expect(privacy).not.toContain('导出/恢复功能尚未提供');
    for (const id of ['F102', 'F104', 'F106', 'F107']) {
      expect(release).toContain(id);
      expect(changelog).toContain(id);
    }
    expect(release).toContain('4aeb58e37840d2aec760fac3e348ab18b9ce1be1');
    expect(release).toContain('不是当前');
  });

  it('recognizes relative links, images and reference definitions but not fenced examples', () => {
    const fence = '\x60'.repeat(3);
    const markdown = [
      '[read](docs/guide.md#first)',
      '![asset](assets/logo.png)',
      '[reference]: docs/check.md',
      '[site](https://example.com)',
      fence + 'md',
      '[fake](docs/missing.md)',
      fence,
    ].join('\n');
    expect(localMarkdownLinks(markdown)).toEqual([
      'docs/guide.md#first', 'assets/logo.png', 'https://example.com', 'docs/check.md',
    ]);
  });

  it('accepts encoded local filenames and ignores URLs and fragments', () => {
    withFixture(root => {
      const issues = auditMarkdown(root, 'docs/README.md', [
        '[local](existing%20file.md#section)',
        '[external](https://example.com)',
        '[fragment](#part)',
        '[email](mailto:hello@example.com)',
        'pnpm typecheck',
      ].join('\n'), new Set(['typecheck']));
      expect(issues).toEqual([]);
    });
  });

  it('reports nonexistent documents, path escape and malformed percent encoding', () => {
    withFixture(root => {
      const issues = auditMarkdown(root, 'docs/README.md', [
        '[missing](not-present.md)',
        '[escape](../../private.md)',
        '[bad](%ZZ.md)',
      ].join('\n'), new Set());
      expect(issues.map(x => x.kind)).toEqual([
        'missing-file', 'outside-repo', 'invalid-link',
      ]);
    });
  });

  it('rejects misspelled pnpm scripts without blocking documented builtins', () => {
    const markdown = [
      'pnpm --silent content:audio:verify',
      'corepack pnpm install --frozen-lockfile',
      'pnpm exec vitest run',
      'pnpm typechek',
    ].join('\n');
    expect(documentedPnpmCommands(markdown)).toEqual([
      'content:audio:verify', 'install', 'exec', 'typechek',
    ]);
    withFixture(root => {
      expect(auditMarkdown(root, 'docs/README.md', markdown,
        new Set(['content:audio:verify'])))
        .toEqual([{ file: 'docs/README.md', kind: 'unknown-script', detail: 'pnpm typechek' }]);
    });
  });

  it('does not treat prose about pnpm as a shell command, while retaining typo checks', () => {
    const markdown = [
      '- pnpm was updated to a stable version.',
      '- pnpm is pinned in the lockfile.',
      '- pnpm typechek',
      'pnpm lint',
    ].join('\n');
    expect(documentedPnpmCommands(markdown)).toEqual(['typechek', 'lint']);
  });

  it('scans nested release docs while excluding root build output and dependencies in all mode', () => {
    withFixture(root => {
      const included = ['docs/release', 'docs/archive/release', 'docs/dist', 'docs/coverage'];
      const excluded = ['release', 'dist', 'dist-electron', 'coverage', '.git', 'node_modules', 'docs/node_modules'];
      for (const directory of [...included, ...excluded]) {
        mkdirSync(path.join(root, directory), { recursive: true });
        writeFileSync(path.join(root, directory, 'probe.md'), '[missing](missing.md)\n');
      }
      const issues = checkDocumentation(root, true);
      expect(issues).toEqual(included.sort().map(directory => ({
        file: directory + '/probe.md', kind: 'missing-file', detail: 'missing.md',
      })));
    });
  });

  it('distinguishes missing maintained files from a passing current documentation set', () => {
    withFixture(root => {
      const issues = checkDocumentation(root);
      expect(issues.some(x => x.kind === 'missing-file')).toBe(true);
    });
  });
});


describe('independent Agent session contract', () => {
  const read = (file: string): string => readFileSync(path.resolve(file), 'utf8');
  const form = read('.github/ISSUE_TEMPLATE/agent_task.yml');
  const agents = read('AGENTS.md');
  const governance = read('docs/engineering/REPOSITORY-GOVERNANCE.md');
  const pr = read('.github/PULL_REQUEST_TEMPLATE.md');
  const validBody = [
    '<!-- voxnelo-agent-task -->',
    '- 关联 Issue：#332',
    '- 基线 SHA：' + 'a'.repeat(40),
    '- 文档同步：AGENTS.md',
    '- 验收证据：fixture only',
    '- 回滚方式：revert',
    '- 剩余工作与下一步：无',
  ].join('\n');

  it('keeps the actual task form, AGENTS, DoD and PR template aligned', () => {
    expect(auditAgentContract(form, agents, governance, pr)).toEqual([]);
  });

  it('rejects required-field drift, priority drift and missing handoff', () => {
    const issues = auditAgentContract(
      form.replace('id: dependencies', 'id: unrelated').replace('- P3', '- P4'),
      agents.replace('## 6. 独立会话关闭', '## 6. old'),
      governance, pr.replace('- 回滚方式：', '- other：'),
    );
    expect(issues.map(issue => issue.detail)).toEqual(expect.arrayContaining([
      'expected one required field: dependencies',
      'priority options must be P0,P1,P2,P3',
      'missing ## 6. 独立会话关闭',
      'missing - 回滚方式：',
    ]));
  });

  it.each([
    ['goal', '目标与版本'],
    ['priority', '优先级'],
    ['dependencies', '依赖与阻塞'],
    ['scope', '范围与入口'],
    ['acceptance', '验收标准'],
    ['verification', '验证与文档'],
    ['handoff', '交接与证据'],
  ])('rejects missing or renamed labels for %s', (id, label) => {
    const line = '      label: ' + label;
    for (const changed of [form.replace(line + '\n', ''), form.replace(line, line + ' changed')]) {
      expect(auditAgentContract(changed, agents, governance, pr).map(issue => issue.detail))
        .toContain('expected one label for ' + id + ': ' + label);
    }
  });

  it('rejects repeated labels within a field and reused labels across fields', () => {
    const label = '      label: 目标与版本';
    for (const changed of [
      form.replace(label, label + '\n' + label),
      form.replace('      label: 优先级', label),
    ]) {
      expect(auditAgentContract(changed, agents, governance, pr).map(issue => issue.detail))
        .toContain('expected one label for goal: 目标与版本');
    }
  });

  it('rejects required=false even when the field label is correct', () => {
    const changed = form.replace('      required: true', '      required: false');
    expect(auditAgentContract(changed, agents, governance, pr).map(issue => issue.detail))
      .toContain('expected one required field: goal');
  });

  it('accepts a completed structural PR fixture and leaves legacy/automated PRs compatible', () => {
    expect(auditAgentPullRequest(validBody)).toEqual([]);
    expect(auditAgentPullRequest('Automated dependency update')).toEqual([]);
  });

  it('rejects incomplete, duplicated or malformed marked PR fields', () => {
    const issues = auditAgentPullRequest(validBody
      .replace('#332', 'TBD')
      .replace('a'.repeat(40), 'short')
      .replace('AGENTS.md', '（更新文件路径）') + '\n- 回滚方式：duplicate');
    expect(issues.map(issue => issue.detail)).toEqual(expect.arrayContaining([
      'missing or invalid 关联 Issue', 'missing or invalid 基线 SHA',
      'missing or invalid 文档同步', 'missing or invalid 回滚方式',
    ]));
  });
});
