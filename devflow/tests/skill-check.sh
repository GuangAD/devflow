#!/usr/bin/env bash
# devflow 技能文档静态检查：结构、引用、模板、主流程旧概念与代码围栏。
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SKILLS="$ROOT/skills"
PROMPTS="$ROOT/prompts"
LIMIT=20000
fail=0

note() { echo "FAIL  $*"; fail=1; }

echo "== 1. SKILL.md 字节数（阈值 $LIMIT） =="
while IFS= read -r f; do
  size=$(wc -c < "$f" | tr -d ' ')
  if [ "$size" -ge "$LIMIT" ]; then
    note "$size  ${f#$ROOT/}"
  else
    echo "ok    $size  ${f#$ROOT/}"
  fi
done < <(find "$SKILLS" -name SKILL.md | sort)

echo
echo "== 2. SKILL.md 引用的 references 是否存在 =="
while IFS= read -r f; do
  dir=$(dirname "$f")
  while IFS= read -r ref; do
    [ -z "$ref" ] && continue
    [ -f "$dir/$ref" ] || [ -n "$(find "$SKILLS" -path "*/$ref" -print -quit)" ] \
      || note "缺失 $ref（引用于 ${f#$ROOT/}）"
  done < <(grep -o 'references/[A-Za-z0-9._/-]*\.md' "$f" 2>/dev/null | sort -u)
done < <(find "$SKILLS" -name SKILL.md | sort)
[ "$fail" -eq 0 ] && echo "ok"

echo
echo "== 3. 主流程不再引用旧产物 =="
out=$(grep -rn "brief-template\|tech-spec-template\|task-spec-template\|plan-template\|completion-report-template\|manual-test-template\|self-check\.md\|slice\.md" \
  --include="*.md" "$SKILLS/dev" "$SKILLS/code-review" "$SKILLS/tdd" "$SKILLS/verification" "$SKILLS/grilling" "$SKILLS/domain-docs" 2>/dev/null)
if [ -n "$out" ]; then
  echo "$out"
  fail=1
else
  echo "ok"
fi

echo
echo "== 4. 新模板与关键状态齐全 =="
for name in requirements plan task spec run result manual-test implementation decisions implementer-prompt; do
  [ -f "$SKILLS/dev/references/templates/$name.md" ] || note "缺模板 $name.md"
done
grep -q 'manual-test\.md' "$SKILLS/dev/references/acceptance.md" || note "acceptance.md 未定义 manual-test.md"
grep -q 'manual-test\.md' "$SKILLS/dev/references/templates/result.md" || note "result 模板未引用 manual-test.md"
grep -q 'implementation\.md' "$SKILLS/dev/references/acceptance.md" || note "acceptance.md 未定义 implementation.md"
grep -q 'implementation\.md' "$SKILLS/dev/references/templates/result.md" || note "result 模板未引用 implementation.md"
grep -q 'implementation\.md' "$SKILLS/dev/SKILL.md" || note "dev/SKILL.md 未接入 implementation.md"
grep -q 'flowchart' "$SKILLS/dev/references/templates/implementation.md" || note "implementation 模板缺少 Mermaid 主图"
grep -q 'sequenceDiagram' "$SKILLS/dev/references/templates/implementation.md" || note "implementation 模板缺少 Mermaid 时序图"
grep -q '实现蓝图' "$SKILLS/dev/references/templates/plan.md" || note "plan 模板缺少实现蓝图"
grep -q '实现蓝图' "$SKILLS/dev/references/planning.md" || note "planning.md 未定义实现蓝图"
grep -q '批准蓝图' "$SKILLS/dev/references/templates/implementation.md" || note "implementation 模板未对照批准蓝图"
grep -q '## 耗时账' "$SKILLS/dev/references/templates/run.md" || note "run 模板缺少耗时账"
grep -q '### 阶段耗时' "$SKILLS/dev/references/templates/run.md" || note "run 模板缺少阶段耗时"
grep -q '### 任务耗时' "$SKILLS/dev/references/templates/run.md" || note "run 模板缺少任务耗时"
grep -q '评审与修复' "$SKILLS/dev/references/templates/run.md" || note "run 模板缺少评审与修复耗时"
grep -q '耗时摘要' "$SKILLS/dev/references/templates/result.md" || note "result 模板缺少耗时摘要"
grep -q '耗时账' "$SKILLS/dev/references/acceptance.md" || note "acceptance.md 未定义耗时账"
grep -q 'tasks/Tn.md' "$SKILLS/dev/references/planning.md" || note "planning.md 未定义 tasks/Tn.md"
grep -q '任务索引' "$SKILLS/dev/references/templates/plan.md" || note "plan 模板缺少任务索引"
grep -q 'tasks/T1.md' "$SKILLS/dev/references/templates/plan.md" || note "plan 模板未引用任务契约文件"
grep -q 'tasks/Tn.md' "$SKILLS/dev/SKILL.md" || note "dev/SKILL.md 未接入 tasks/Tn.md"
grep -q 'templates/spec.md' "$SKILLS/dev/references/planning.md" || note "planning.md 未引用 spec 模板"
grep -q 'spec.md' "$SKILLS/dev/references/templates/plan.md" || note "plan 模板未提及 spec.md"
grep -q 'plan_hash' "$SKILLS/dev/references/planning.md" || note "planning.md 未定义 spec 纳入 plan_hash"
grep -q '有序或无序列表' "$SKILLS/dev/references/planning.md" || note "planning.md 未要求任务正文列表化"
grep -q '签名' "$SKILLS/dev/references/templates/task.md" || note "task 模板未要求代码接口签名"
grep -q '签名' "$SKILLS/dev/references/templates/spec.md" || note "spec 模板未要求接口签名"
grep -q '用途' "$SKILLS/dev/references/templates/task.md" || note "task 模板未要求接口说明用途"
grep -q '用途' "$SKILLS/dev/references/templates/spec.md" || note "spec 模板未要求接口说明用途"
grep -q '说明用途' "$SKILLS/dev/references/planning.md" || note "planning.md 未要求接口说明用途"
grep -q '独立 reviewer subagent' "$SKILLS/code-review/SKILL.md" || note "code-review 未要求独立 reviewer subagent 评审"
grep -q '不使用上下文判据' "$SKILLS/dev/references/execution.md" || note "execution.md 仍保留上下文判据"
grep -q '所有任务评审与整特性终审都必须由独立 reviewer subagent' "$SKILLS/dev/references/execution.md" || note "execution.md 未强制所有评审由 subagent 执行"
grep -q '新上下文窗口' "$SKILLS/dev/references/execution.md" || note "execution.md 未要求新上下文窗口"
grep -q '不需要在任务中再次索要授权' "$SKILLS/dev/references/execution.md" || note "execution.md 未声明按流程执行即授权派发"
grep -q '新上下文窗口' "$SKILLS/dev/references/templates/implementer-prompt.md" || note "implementer prompt 未要求新上下文窗口"
grep -q '新上下文窗口' "$SKILLS/code-review/references/reviewer-prompt.md" || note "reviewer prompt 未要求新上下文窗口"
for phase in draft-requirements awaiting-gate-1 draft-plan awaiting-gate-2 developing awaiting-gate-3 accepted; do
  grep -q "$phase" "$SKILLS/dev/SKILL.md" || note "dev/SKILL.md 缺状态 $phase"
done
[ "$fail" -eq 0 ] && echo "ok"

echo
echo "== 5. frontmatter 完整 =="
while IFS= read -r f; do
  head -5 "$f" | grep -q '^name:' || note "缺 name  ${f#$ROOT/}"
  head -5 "$f" | grep -q '^description:' || note "缺 description  ${f#$ROOT/}"
done < <(find "$SKILLS" -name SKILL.md | sort)

echo
echo "== 6. Markdown 代码围栏成对 =="
while IFS= read -r f; do
  fences=$(grep -c '^```' "$f" || true)
  if [ $((fences % 2)) -ne 0 ]; then note "围栏为奇数 ${f#$ROOT/} ($fences)"; fi
done < <(find "$SKILLS" "$PROMPTS" -name '*.md' | sort)

echo
if [ "$fail" -eq 0 ]; then
  echo "PASS"
else
  echo "FAILED"
fi
exit "$fail"
