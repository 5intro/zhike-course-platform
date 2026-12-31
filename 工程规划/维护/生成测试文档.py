"""将结构化的计划用例生成阅读文档；不连接服务，也不执行用例。"""
from collections import Counter
from pathlib import Path
import json

root = Path(__file__).resolve().parent.parent
cases = json.loads((root / '维护' / '测试用例数据.json').read_text(encoding='utf-8'))
groups = {
    'U': '用户管理', 'C': '课程管理', 'CL': '班级与学生', 'HW': '作业',
    'AI': 'AI助教', 'QB': '题型题库', 'EX': '考试', 'KG': '知识图谱',
    'LAB': '实验评测', 'OPS': '部署资源与工程规范', 'E2E': '跨模块贯通',
}
counts = Counter(c['id'].split('-')[1] for c in cases)
assert len({c['id'] for c in cases}) == len(cases)
lines = [
    '# 详细测试用例', '',
    f'版本 v0.3。共{len(cases)}条计划用例。全部为待执行；这里记录预期行为，不代表系统已通过测试。', '',
    '固定数据F-BASE、F-TIME、F-HW、F-EXAM、F-KG、F-LAB和F-AI由测试总规划定义。每条用例应独立准备或还原数据，不依赖上一条执行成功。', '',
    '## 用例分组', '', '| 前缀 | 范围 | 数量 |', '|---|---|---:|',
]
for prefix, name in groups.items():
    lines.append(f'| TC-{prefix} | {name} | {counts[prefix]} |')
lines += [
    '', '## 执行记录', '',
    '每次执行另记构建版本、环境、主责主机、执行主机、执行时间、实际结果、证据路径和缺陷编号。失败或阻塞如实保留；复测关联原缺陷。API状态遵守全局规范：未登录401，可见对象无写权403，不可见对象404。', '',
    '至少保留操作层和数据层两类证据。自动化用例需要断言下面列出的业务结果；不使用仅检查HTTP成功或截图存在的空验证。资源与隔离样本先验证外层保护，再运行会触限的受控程序。', '',
]
for prefix, name in groups.items():
    lines += [f'## {name}', '']
    for case in [c for c in cases if c['id'].split('-')[1] == prefix]:
        if prefix == 'OPS':
            layer = 'Linux 与 Docker Compose 运维、资源观测或工程边界检查，按用例适用环境执行'
        elif prefix == 'E2E':
            layer = 'Playwright浏览器贯通 + 真实API及PostgreSQL核验'
        elif prefix == 'LAB':
            layer = '业务API + 真实受限容器或故障桩 + 任务数据核验'
        elif prefix == 'AI':
            layer = 'React/API + 可控模型桩；标明真实模型的用例另做真实调用'
        else:
            layer = 'API/PostgreSQL集成；涉及页面的步骤同步使用React组件或浏览器验证'
        lines += [
            f"### {case['id']} {case['title']}", '',
            f"关联需求：{'、'.join(case['requirements'])}。优先级：{case['priority']}。状态：待执行。", '',
            f'测试层次：{layer}。', '',
            f"前置条件与数据：{case['preconditions']}。", '',
            '操作步骤：', '',
        ]
        lines += [f'{i}. {step}。' for i, step in enumerate(case['steps'], 1)]
        lines += ['', '预期结果：', '']
        lines += [f'- {expected}。' for expected in case['expected']]
        lines += ['', f"持久化检查与证据：{case['evidence']}。", '']
lines += ['## 需求覆盖索引', '', '| 需求编号 | 用例 |', '|---|---|']
requirements = sorted({r for c in cases for r in c['requirements']})
for req in requirements:
    ids = '、'.join(c['id'] for c in cases if req in c['requirements'])
    lines.append(f'| {req} | {ids} |')
lines += ['', '用例数据与阅读文档同步维护。新增或修改用例后重新生成，并核对需求覆盖、预期数值和实际实现的一致性。', '']
(root / '05_详细测试用例.md').write_text('\n'.join(lines), encoding='utf-8', newline='\n')
print(f'Generated {len(cases)} planned cases; no tests executed.')
