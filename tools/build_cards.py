# -*- coding: utf-8 -*-
"""从《商务英语期末复习资料.docx》生成复习卡片数据 js/cards-data.js。

用法（在 review-app 目录下）：
    python tools/build_cards.py
    python tools/build_cards.py source/商务英语期末复习资料.docx js/cards-data.js

题库结构：
    window.REVIEW_DATA = {
      version, generatedAt,
      sections: [{id, name, desc, icon, color}],
      decks:    [{id, section, name, desc}],
      cards:    [{id, deck, type, front, options?, answer, back, source}]
    }
其中 type = "mcq"（选择题，answer 为选项字母）或 "qa"（问答 / 默写，answer 为参考答案）。
"""
import json
import os
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from datetime import datetime

W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'

SECTIONS = [
    {"id": "grammar", "name": "语法专项", "desc": "虚拟语气 · 情态动词 + 完成时 · 委婉语", "icon": "📐", "color": "#0f9d8a"},
    {"id": "vocab", "name": "词汇辨析专项", "desc": "形近 / 近义 / 场景用词 + 24 道例题", "icon": "🔎", "color": "#5b6ef5"},
    {"id": "trans", "name": "翻译专项", "desc": "策略 · 必背词 · 术语 · 信函 · 政经", "icon": "✍️", "color": "#e08a1e"},
]

DECKS = [
    {"id": "g-subj", "section": "grammar", "name": "虚拟语气", "desc": "if 条件句、倒装、should 虚拟、特殊句型 + 15 题"},
    {"id": "g-modal", "section": "grammar", "name": "情态动词 + 完成时", "desc": "过去推测 vs 虚拟含义 + 10 题"},
    {"id": "g-eup", "section": "grammar", "name": "委婉语", "desc": "分类高频表达、信函留有余地 + 9 题"},
    {"id": "v-form", "section": "vocab", "name": "形近 / 易混词", "desc": "15 组形近、同根、易混词辨析"},
    {"id": "v-adj", "section": "vocab", "name": "近义形容词与名词", "desc": "13 组近义形容词、名词辨析"},
    {"id": "v-verb", "section": "vocab", "name": "近义动词与动词短语", "desc": "26 组近义动词、短语辨析"},
    {"id": "v-scene", "section": "vocab", "name": "场景用词与固定搭配", "desc": "9 组场景词、人物称谓、熟词僻义"},
    {"id": "v-mcq", "section": "vocab", "name": "词汇例题精练", "desc": "24 道课堂原题"},
    {"id": "t-strategy", "section": "trans", "name": "翻译策略与方法", "desc": "得分要点 + 11 个策略 / 方法 / 文本类型"},
    {"id": "t-words", "section": "trans", "name": "课堂 15 词必背", "desc": "In-class Tasks 原题 + 答案"},
    {"id": "t-terms", "section": "trans", "name": "商务外贸术语", "desc": "10 组术语 + 例句"},
    {"id": "t-signs", "section": "trans", "name": "公示语与公共标识", "desc": "13 条高频公示语"},
    {"id": "t-culture", "section": "trans", "name": "文化负载词与网络热词", "desc": "5 条创意翻译"},
    {"id": "t-politics", "section": "trans", "name": "政经高频表达", "desc": "15 条官方固定表达"},
    {"id": "t-claim", "section": "trans", "name": "索赔信与关键词", "desc": "索赔信 5 句 + 11 个关键词"},
    {"id": "t-letters", "section": "trans", "name": "邀约 / 付款信函", "desc": "两封信 + 高频句型与短语"},
    {"id": "t-sentence", "section": "trans", "name": "长难句与政经段落", "desc": "定语从句长难句 + 十八大 / 二十大段落"},
    {"id": "t-basics", "section": "trans", "name": "商务信函 12 要素", "desc": "信函格式要素中英对照"},
    {"id": "t-docs", "section": "trans", "name": "常用单证与票据", "desc": "10 种单证的辨析"},
    {"id": "t-orgs", "section": "trans", "name": "国际组织缩写", "desc": "15 个国际组织全称"},
    {"id": "t-climate", "section": "trans", "name": "气候与双碳词汇", "desc": "12 个双碳术语 + 碳汇定义"},
]


# ---------------------------------------------------------------- docx 解析

def read_blocks(path):
    """把 docx 主体解析成顺序排列的 {type:'p', text} / {type:'table', rows} 块。"""
    z = zipfile.ZipFile(path)
    root = ET.fromstring(z.read('word/document.xml'))
    body = root.find(W + 'body')

    def para_text(p):
        return ''.join(t.text or '' for t in p.iter(W + 't')).strip()

    blocks = []
    for child in body:
        if child.tag == W + 'p':
            txt = para_text(child)
            if txt:
                blocks.append({'type': 'p', 'text': txt})
        elif child.tag == W + 'tbl':
            rows = []
            for tr in child.findall(W + 'tr'):
                cells = []
                for tc in tr.findall(W + 'tc'):
                    ct = '\n'.join(para_text(p) for p in tc.findall(W + 'p') if para_text(p))
                    cells.append(ct.strip())
                rows.append(cells)
            blocks.append({'type': 'table', 'rows': rows})
    return blocks


# ---------------------------------------------------------------- 题目解析

ITEM_RE = re.compile(r'^([①②③④⑤⑥⑦⑧⑨⑩])\s*(.+)$')

MCQ_MARKERS = [
    ("1.7 虚拟语气自测", "g-subj", "虚拟语气自测"),
    ("2.1 课件 Test", "g-modal", "情态动词课件 Test"),
    ("2.2 补充练习", "g-modal", "情态动词补充练习"),
    ("3.3 委婉语自测", "g-eup", "委婉语自测"),
    ("5. 例题精练", "v-mcq", "词汇例题精练"),
]


def parse_options(line):
    """把「A. xxx　B. xxx　C. xxx　D. xxx」解析成 [{'k':'A','t':'xxx'}, ...]。"""
    s = line.replace('\u3000', ' ').strip()
    # 在 A. / B. / C. / D. 前切分（要求前面是空白或行首）
    parts = re.split(r'(?:^|\s+)([A-D])[.、．]\s*', s)
    # parts: ['', 'A', 'xxx', 'B', 'xxx', ...]
    opts = []
    for i in range(1, len(parts) - 1, 2):
        opts.append({'k': parts[i], 't': parts[i + 1].strip()})
    return opts


def parse_mcqs(blocks):
    """扫描「题目 / 选项 / 【解答】」三行块，按所在小节归入对应 deck。"""
    cards = []
    current_deck, current_name = None, ""
    counters = {}
    # 先按顺序建立每个块对应的段落序号
    for i, b in enumerate(blocks):
        if b['type'] != 'p':
            continue
        text = b['text']
        for marker, deck, name in MCQ_MARKERS:
            if text.startswith(marker):
                current_deck, current_name = deck, name
        if not text.startswith('【解答】'):
            continue
        m = re.match(r'^【解答】\s*([A-D])[。.,，、]?\s*(.*)$', text, re.S)
        if not m or i < 2:
            continue
        ans_key, expl = m.group(1), m.group(2).strip()
        opt_block = blocks[i - 1]
        q_block = blocks[i - 2]
        if opt_block['type'] != 'p' or q_block['type'] != 'p':
            continue
        if not opt_block['text'].lstrip().startswith('A.'):
            continue
        opts = parse_options(opt_block['text'])
        if len(opts) < 2:
            print('  [warn] 选项解析失败:', opt_block['text'][:60], file=sys.stderr)
            continue
        qmatch = re.match(r'^(\d+)[.、．]\s*(.+)$', q_block['text'], re.S)
        if not qmatch:
            print('  [warn] 题号解析失败:', q_block['text'][:60], file=sys.stderr)
            continue
        num, stem = qmatch.group(1), qmatch.group(2).strip()
        counters[current_deck] = counters.get(current_deck, 0) + 1
        cards.append({
            'deck': current_deck,
            'type': 'mcq',
            'front': stem,
            'options': opts,
            'answer': ans_key,
            'back': expl,
            'source': f"{current_name} 第{num}题",
        })
    return cards


# ---------------------------------------------------------------- 组卡辅助

class Builder:
    def __init__(self):
        self.cards = []

    def add(self, deck, front, answer, back="", source="", options=None, type_="qa"):
        card = {
            'deck': deck,
            'type': type_,
            'front': front.strip(),
            'answer': answer.strip(),
            'back': (back or "").strip(),
            'source': source.strip(),
        }
        if options is not None:
            card['options'] = options
        self.cards.append(card)

    def add_many(self, deck, rows, source=""):
        for front, answer, back in rows:
            self.add(deck, front, answer, back, source)


def strip_bullet(s):
    return re.sub(r'^[•·]\s*', '', s).strip()


def find_table(blocks, predicate, label):
    for b in blocks:
        if b['type'] == 'table' and b['rows'] and predicate(b['rows']):
            return b['rows']
    raise RuntimeError(f'找不到表格：{label}')


def split_en_cn(s):
    """把 "domestication 归化" 拆成 ("domestication", "归化")。"""
    m = re.match(r'^([A-Za-z][A-Za-z0-9 /()\'\-.,]*?)\s+([\u4e00-\u9fff].*)$', s.strip())
    if m:
        return m.group(1).strip(), m.group(2).strip()
    return s.strip(), ""


def find_para(blocks, prefix):
    for b in blocks:
        if b['type'] == 'p' and b['text'].startswith(prefix):
            return b['text']
    raise RuntimeError(f'找不到段落：{prefix}')


def iter_all_lines(blocks):
    """按文档顺序产出所有文字行（包括表格单元格里的多行文本）。"""
    for b in blocks:
        if b['type'] == 'p':
            yield b['text']
        else:
            for row in b['rows']:
                for cell in row:
                    for line in cell.split('\n'):
                        line = line.strip()
                        if line:
                            yield line


def collect_numbered_groups(blocks, heading):
    """收集文档中所有以 heading 开头的行后面连续的 ①-⑩ 条目，返回二维列表。"""
    groups, current, started = [], None, False
    for text in iter_all_lines(blocks):
        if text.startswith(heading):
            if current:
                groups.append(current)
            current, started = [], True
            continue
        if started:
            m = ITEM_RE.match(text)
            if m:
                current.append(m.group(2).strip())
            elif current:
                groups.append(current)
                current, started = None, False
    if current:
        groups.append(current)
    return groups


# ---------------------------------------------------------------- 语法专项

def build_grammar(blocks, b):
    # ---- if 条件句三种时间（表格：时间 / if 从句 / 主句 / 例句）
    t_if = find_table(blocks, lambda r: r[0][:3] == ['时间', 'if 从句谓语', '主句谓语'], 'if 条件句')
    for row in t_if[1:]:
        when, ifpred, mainpred, example = row[:4]
        b.add('g-subj',
              f'if 条件句（{when}）：从句谓语和主句谓语分别是什么？',
              f'从句：{ifpred}\n主句：{mainpred}',
              f'例句：{example}',
              '1.1 if 条件句的三种时间')
    b.add('g-subj',
          'if 条件句三种时间谓语速记口诀？',
          '现在用过去式，过去用 had done，将来用 should do / were to do；主句始终是 would / could / might / should +（have）do。',
          '与现在相反：If I were you, I would accept the offer.\n与过去相反：Had we invested earlier, we would have dominated the market.\n与将来相反：Should any dispute arise, the matter shall be submitted to arbitration.',
          '1.1 速记')

    # ---- 省略 if 的倒装
    b.add('g-subj',
          '省略 if 的虚拟倒装怎么变？否定词怎么处理？',
          '把 had / were / should 提到主语前，省略 if。否定词 not 不提前：Had it not been for... = If it had not been for...',
          'Had you got up earlier, you wouldn\'t have been late.\nWere I you, I would go to the party.\nShould you require further details, do not hesitate to contact us.',
          '1.2 省略 if 的倒装')
    b.add('g-subj',
          'Had you got up earlier, you ____ late.（如果你早点起床，就不会迟到了）',
          'wouldn\'t have been',
          '省略 if 的倒装：Had + 主语 + 过去分词；对过去虚拟，主句用 would + have done。',
          '1.2 倒装例句')
    b.add('g-subj',
          'Were I you, I ____ to the party.（如果我是你，我就会去参加聚会）',
          'would go',
          'Were I you = If I were you；对现在虚拟，主句用 would + 动词原形。',
          '1.2 倒装例句')
    b.add('g-subj',
          'Had it not been for the invention of the robot, such probes ____ into outer space.（要不是发明了机器人，这些探测器可能就不会被发射到外太空）',
          'might not have been launched',
          'Had it not been for = If it had not been for（否定词 not 不提前）；对过去虚拟，主句用 might + have been done。',
          '1.2 倒装例句')

    # ---- (should) do 用法
    t_words = find_table(blocks, lambda r: r[0][:2] == ['类别', '高频词（课件列出）'], 'should 动词名词表')
    verb_list = t_words[1][1]
    noun_list = t_words[2][1]
    b.add('g-subj',
          '哪些动词后的 that 从句要用 (should) + 动词原形？',
          verb_list,
          '助记：建议、要求、命令、决定、坚持（suggest, advise, propose, recommend, demand, require, request, insist, order, command, rule, stipulate, urge, move, prefer, desire, decide, resolve）。',
          '1.3 (should) do')
    b.add('g-subj',
          '哪些名词后的从句要用 (should) + 动词原形？',
          noun_list,
          '助记：suggestion, proposal, recommendation, advice, demand, requirement, request, order, resolution, decision, insistence。',
          '1.3 (should) do')
    b.add('g-subj',
          'suggest 和 insist 什么时候不用虚拟语气？',
          'suggest 表“暗示、表明”、insist 表“坚持认为”时，从句用陈述语气，不用虚拟语气。',
          '例：His pale face suggested that he was ill.\nHis smile suggested that he was satisfied.',
          '1.3 注意')

    t_examples = find_table(blocks, lambda r: r[0][:2] == ['课件例句', '译文 / 考点'], 'should 课件例句')
    for row in t_examples[1:]:
        en, note = row[0], row[1]
        # 中文译文与括号里的考点拆开
        m = re.match(r'^(.*?)（(.+)）\s*$', note)
        cn, tag = (m.group(1), m.group(2)) if m else (note, "")
        b.add('g-subj',
              f'用 (should) + 动词原形翻译：{cn}',
              en,
              f'考点：{tag}' if tag else '',
              '1.3 课件例句')

    # ---- It is + adj / done + that
    b.add('g-subj',
          'It is + 形容词 / 过去分词 + that... 句型，从句谓语用什么？常见词有哪些？',
          '(should) + 动词原形',
          '常见：It is suggested / decided / arranged / necessary / essential / important / imperative / strange / natural / incredible / advisable / appropriate / vital + that + 主语 + (should) + 动词原形。',
          '1.4 It is + adj/done + that')
    b.add_many('g-subj', [
        ('It is imperative that the contract ____ before signing.（合同签署前必须审查）',
         'be reviewed',
         'It is imperative that... 从句用 (should) + 动词原形；contract 与 review 为被动关系，用 (should) be reviewed。'),
        ('It was arranged that the party ____ in English.（安排这次聚会用英语进行）',
         'should be conducted',
         'arrange 后的 that 从句用 (should) + 动词原形；party 与 conduct 为被动关系。'),
        ('It\'s essential that the students ____ while listening to the lectures.（学生听讲座时做笔记是必要的）',
         'should take notes',
         'It\'s essential that... 从句用 (should) + 动词原形。'),
        ('It is imperative that governments around the world ____ to protect the environment at home and abroad.（世界各国政府必须制定法律来保护国内外的环境）',
         'enact laws',
         'It is imperative that... 从句用 (should) + 动词原形，should 常省略。'),
    ], '1.4 课件例句')

    # ---- 特殊句型 high time / would rather / wish
    t_special = find_table(blocks, lambda r: r[0][:2] == ['句型', '从句谓语'], '特殊句型')
    for row in t_special[1:]:
        pattern, pred, example = row[:3]
        if pattern.startswith('It is high'):
            front = 'It is high / about time that sb... 从句谓语用什么？'
            back = f'{example}\n也可用 should + do，但 should 不能省。'
        elif pattern.startswith('would rather'):
            front = 'would rather / had rather / would as soon / would sooner + 从句，谓语用什么？'
            back = example
        else:
            front = 'wish + 从句，谓语用什么？'
            back = example
        b.add('g-subj', front, pred, back, '1.5 特殊句型')

    # ---- 错综时间 / 含蓄条件
    b.add('g-subj',
          '错综时间条件句怎么判断谓语？',
          '主句与从句动作发生的时间不一致，要分别判断、分别选谓语。',
          'If you had taken my advice then, you would not be in trouble now.（从句指过去，主句指现在）\nYou would be much better off now if you had taken my advice.',
          '1.6 错综时间条件句')
    b.add('g-subj',
          '含蓄条件句的常见标志词和用法？',
          '条件不通过 if 从句表达，而用 without / but for / otherwise / or 等暗示；或前句是假设虚拟、后句是事实陈述。',
          'Without these achievements, the opening of the west couldn\'t have occurred.\nI would have gone to visit him in the hospital had it been at all possible, but I was fully occupied the whole of last week.',
          '1.6 含蓄条件句')

    # ---- 易错提醒
    errs = collect_numbered_groups(blocks, '易错提醒')
    subj_errs, modal_errs = errs[0], errs[1]
    b.add_many('g-subj', [
        ('should 可省略，但被动语态要保留什么？', '保留 be：be reviewed / be made / be conducted。',
         'It is imperative that the contract be reviewed before signing.'),
        ('suggest 表“暗示、表明”、insist 表“坚持认为”时，从句用什么语气？', '陈述语气。',
         'His smile suggested that he was satisfied.（不用虚拟语气）'),
        ('would rather 后接从句和 would rather do sth 分别怎么用？',
         'would rather 后接从句用过去式；would rather do sth 是“宁愿做某事”，后接动词原形。',
         'I\'d rather you didn\'t stay here. / I would rather stay at home.'),
        ('would / should / could have done 与 must / may / can\'t have done 的区别？',
         'would / should / could have done 可表虚拟；must / may / can\'t have done 表推测，注意区分。',
         'should have done 本应该做却没做；must have done 一定做了。'),
    ], '1.7 易错提醒')

    # ---- 情态动词 + 完成时
    b.add('g-modal',
          '情态动词 + 完成时的结构和两种用法？',
          '结构：情态动词 + have + 过去分词。\n① 对过去情况的推测；② 表示“本应该 / 本可以 / 本不必”等与事实相反的含义。',
          'must have done 一定做了；could have done 本可以做而没做。',
          '2. 情态动词 + 完成时')
    t_modal = find_table(blocks, lambda r: r[0][:3] == ['结构', '含义', '例句'], '情态动词 + 完成时')
    for row in t_modal[1:]:
        struct, meaning, example = row[:3]
        if 'must have been' in struct:
            front = 'must have been 与 must have gone 的区别？'
        else:
            front = f'{struct} 的含义？'
        b.add('g-modal', front, meaning, f'例句：{example}', '2. 情态动词 + 完成时')
    b.add_many('g-modal', [
        ('表示“本可以做（而没做）”的结构？', 'could have done',
         'Some women could have made a good salary in a job instead of staying home, but they decided not to work for the sake of the family.'),
        ('表示“本应该做（而没做）”的结构？', 'should / ought to have done', 'You should have arrived earlier.'),
        ('表示“本不该做（却做了）”的结构？', 'shouldn\'t have done', 'You shouldn\'t have told him the truth.'),
        ('表示“本不必做（却做了）”的结构？', 'needn\'t have done', 'You needn\'t have told me the news.'),
        ('表示“对过去否定推测：不可能做了”的结构？', 'can\'t / couldn\'t have done',
         'Without these achievements, the opening of the west couldn\'t have occurred.'),
    ], '2. 情态动词 + 完成时（反向）')
    if len(modal_errs) >= 5:
        b.add_many('g-modal', [
            ('must have done 的否定推测怎么说？', '用 can\'t / couldn\'t have done，不用 mustn\'t have done；must have done 只用于肯定推测。', ''),
            ('needn\'t have done 与 didn\'t need to do 的区别？', 'needn\'t have done：本不必做却做了；didn\'t need to do：不需要做，也没做。', ''),
            ('should have done 与 shouldn\'t have done 的含义？', 'should have done：本应该做（而没做），常含责备、遗憾；shouldn\'t have done：本不该做（却做了）。', ''),
            ('could have done 与 couldn\'t have done 的用法？', 'could have done：本可以做而没做；couldn\'t have done：可表否定推测，也可表“不可能做到”。', ''),
            ('without / but for 含蓄条件句中，主句用什么？', 'would / could / might + have done。', 'Without these achievements, the opening of the west couldn\'t have occurred.'),
        ], '2.2 易错提醒')

    # ---- 委婉语
    b.add('g-eup',
          '什么是委婉语（euphemism）？',
          '用温和、间接、不冒犯的说法代替直接、刺耳或令人尴尬的表达。',
          '商务英语中常见于谈判、信函、投诉、索赔等场景，既能保全面子，又能避免直接冲突。',
          '3. 委婉语')
    b.add('g-eup',
          '委婉语的常见构成方式（5 种）及例子？',
          '① 模糊替代：the Big C（癌症）、ladies\' room（女厕所）\n② 弱化 / 反说：less well-off（不太宽裕的）、underprivileged（弱势的）\n③ 职业美化：sanitary engineer（清洁工）\n④ 比喻 / 引申：in the family way（怀孕）、pass away（去世）\n⑤ 身份 / 年龄中性化：senior citizen（老年人）、underachievers（学习上无建树的学生）',
          '', '3. 常见构成方式')
    t_eup = find_table(blocks, lambda r: r[0][:3] == ['主题', '委婉表达', '说明'], '委婉语分类表')
    eup_fronts = {
        '怀孕': '表示“怀孕”的委婉语有哪些？',
        '死亡': '表示“死亡”的委婉语有哪些？',
        '贫穷（总体 / 国家）': '表示“贫穷（总体 / 国家）”的委婉语有哪些？',
        '穷人（个人 / 家庭）': '表示“穷人（个人 / 家庭）”的委婉语有哪些？',
        '老': '表示“老”的委婉语有哪些？',
        '成绩差的学生': '表示“成绩差的学生”的委婉语有哪些？',
        '职业 / 疾病 / 其他': '职业美化、疾病、禁忌语的高频委婉表达有哪些？',
    }
    for row in t_eup[1:]:
        theme, expr, note = row[:3]
        b.add('g-eup', eup_fronts.get(theme, f'表示“{theme}”的委婉语有哪些？'), expr, note, '3.1 高频委婉语分类表')
    b.add_many('g-eup', [
        ('委婉告知坏消息（“我们恐怕……” / “我们遗憾地通知……”）', 'We are afraid that... / We regret to inform you that...', ''),
        ('礼貌请求（比 Please... 更正式）', 'We would appreciate it if you could...', ''),
        ('更客气的请求句式（“如蒙……”）', 'It would be very kind of you if you could...', ''),
        ('索赔时代替 have to 的书面表达（“不得不”）', 'We are compelled to claim on you...',
         'be compelled to 代替 have to，更书面，也更显“不得不”。'),
        ('accept this claim 与 admit liability 的区别？',
         'accept this claim：同意理赔、处理索赔（措辞留有余地，不一定承认法律责任）；admit liability：承认法律责任。', ''),
        ('催复时比 Please reply soon 更礼貌的说法？', 'Please confirm your attendance at your earliest convenience.', ''),
    ], '3.2 商务信函中的委婉')


# ---------------------------------------------------------------- 词汇专项

def build_vocab(blocks, b):
    table_defs = [
        (['词组', '核心区别', '典型搭配 / 例句'], 'v-form', '形近 / 同根 / 易混词'),
        (['词组', '核心区别', '典型搭配 / 例句'], 'v-adj', '近义形容词与名词'),
        (['词组', '核心区别', '典型搭配 / 例句'], 'v-verb', '近义动词与动词短语'),
        (['场景 / 词组', '核心区别', '典型搭配 / 例句'], 'v-scene', '场景用词与固定搭配'),
    ]
    found = 0
    for tb in blocks:
        if tb['type'] != 'table' or not tb['rows']:
            continue
        header = tb['rows'][0]
        for hdr, deck, src in table_defs:
            if header[:3] == hdr:
                # 按照出现顺序匹配三张「词组」表 → 形近 / 形容词名词 / 动词
                if hdr == ['词组', '核心区别', '典型搭配 / 例句']:
                    deck = ['v-form', 'v-adj', 'v-verb'][found]
                    src = ['1. 形近 / 同根 / 易混词', '2. 近义形容词与名词', '3. 近义动词与动词短语'][found]
                    found += 1
                for row in tb['rows'][1:]:
                    group, diff, colloc = (row + ['', '', ''])[:3]
                    title = f'【{group}】核心区别与典型搭配？' if not re.search(r'[\u4e00-\u9fff]', group) else f'【{group}】高频表达与用法？'
                    b.add(deck, title, diff, f'典型搭配 / 例句：{colloc}', src)
                break
    b.add('v-mcq',
          '词汇题做题顺序（三步）？',
          '① 先看空格前后的介词 / 搭配：如 avail oneself of、be compatible with、be in session、frugal of。\n② 再看语义方向：是“潜在 / 短暂 / 徒劳 / 有效”等形容词，还是“转移 / 传输 / 转变 / 超越”等动作。\n③ 最后看场景：会议、法庭、审计、谈判、家庭、费用等场景各有固定用词。',
          '', '词汇题做题顺序')


# ---------------------------------------------------------------- 翻译专项

def build_trans(blocks, b):
    # ---- 得分要点 + 策略表
    b.add('t-strategy',
          '翻译题得分要点（三条）？',
          '① 术语 / 文化词：准确优先，固定译名要背（如 A Study in Scarlet、Emancipation Proclamation）。\n② 商务信函：格式齐全（称呼—正文—结尾敬语—签名）；语气正式、礼貌；关键术语不能错。\n③ 段落翻译：先找主谓，再处理定语从句、分词短语；政经文本注意官方固定表达。',
          '', '翻译题得分要点')
    t_strategy = find_table(blocks, lambda r: r[0][:3] == ['类别', '英文', '要点 / 示例'], '翻译策略表')
    for row in t_strategy[1:]:
        cat, en_cn, note = row[:3]
        en, cn = split_en_cn(en_cn)
        b.add('t-strategy', f'{cn}（{en}）：要点 / 示例？', note, f'类别：{cat}', f'1. {cat}')

    # ---- 15 词必背
    t_words = find_table(blocks, lambda r: r[0][:3] == ['中文', '英文', '备注 / 易错点'], '15 词必背')
    for row in t_words[1:]:
        cn, en, note = row[:3]
        b.add('t-words', f'中译英：{cn}', en, note, '2. 课堂 15 词必背')

    # ---- 商务外贸术语
    t_terms = find_table(blocks, lambda r: r[0][:3] == ['术语', '英文 / 缩写', '例句与译文'], '商务外贸术语')
    for row in t_terms[1:]:
        cn, en, note = row[:3]
        b.add('t-terms', f'商务术语：{cn}', en, note, '3. 商务外贸术语 10 组')

    # ---- 公示语（第一张「中文 / 英文 / 说明」表）
    cn_en_note_tables = [tb['rows'] for tb in blocks if tb['type'] == 'table' and tb['rows'] and tb['rows'][0][:3] == ['中文', '英文', '说明']]
    t_signs, t_culture = cn_en_note_tables[0], cn_en_note_tables[1]
    for row in t_signs[1:]:
        cn, en, note = row[:3]
        b.add('t-signs', f'公示语：{cn}', en, note, '4.1 公示语与公共标识')

    # ---- 文化负载词与网络热词
    for row in t_culture[1:]:
        cn, en, note = row[:3]
        b.add('t-culture', f'文化 / 网络热词：{cn}', en, note, '4.2 文化负载词与网络热词')

    # ---- 政经高频表达（两列表第一张：中文 / 英文）
    two_col = [tb['rows'] for tb in blocks if tb['type'] == 'table' and tb['rows'] and tb['rows'][0][:2] == ['中文', '英文'] and len(tb['rows'][0]) == 2]
    t_pol = two_col[0]
    for row in t_pol[1:]:
        cn, en = row[:2]
        b.add('t-politics', f'政经表达：{cn}', en, '', '4.3 政经高频表达')

    # ---- 索赔信（第一张中文原文 / 英文译文表）
    orig_tables = [tb['rows'] for tb in blocks if tb['type'] == 'table' and tb['rows'] and tb['rows'][0][:2] == ['中文原文', '英文译文']]
    t_claim, t_inv, t_pay, t_18, t_20 = orig_tables[:5]
    claim_rows = t_claim[1:]
    for row in claim_rows:
        cn, en = row[:2]
        if cn.strip() in ('敬启者：', '此致'):
            continue
        b.add('t-claim', f'索赔信翻译：{cn}', en, '', '5.1 索赔信')
    b.add('t-claim', '索赔信的开头称呼与结尾敬语？', 'Dear Sirs, ... Yours faithfully,', '', '5.1 索赔信')
    t_key = find_table(blocks, lambda r: r[0][:2] == ['关键词', '含义 / 用法'], '索赔信关键词')
    for row in t_key[1:]:
        key, note = row[:2]
        b.add('t-claim', f'索赔信关键词：{key}', note, '', '5.1 关键词')

    # ---- 邀约传真
    for row in t_inv[1:]:
        cn, en = row[:2]
        if cn.strip() in ('此致',):
            continue
        b.add('t-letters', f'邀约传真翻译：{cn}', en, '', '5.2 邀约传真')
    b.add_many('t-letters', [
        ('邀约句型：我们很荣幸邀请您……', 'We are honored to invite you to...', ''),
        ('邀约句型：将于……至……在……举行（非限制性定语从句）', 'which will be held at... from... to...', ''),
        ('邀约句型：反响热烈、广受好评', 'be extremely well received', ''),
        ('邀约句型：如蒙……将不胜感激（公文 / 商务高频请求句型）', 'We would greatly appreciate it if you could...', ''),
        ('邀约句型：尽快（比 as soon as possible 更正式、礼貌）', 'at your earliest convenience', ''),
        ('邀约句型：确认出席', 'confirm your attendance', ''),
    ], '5.2 邀约句型')
    # ---- 付款条件变更信函
    for row in t_pay[1:]:
        cn, en = row[:2]
        if cn.strip() in ('此致',):
            continue
        b.add('t-letters', f'付款条件信函翻译：{cn}', en, '', '5.3 付款条件变更信函')
    # ---- 商务信函高频短语
    t_phr = two_col[1]
    for row in t_phr[1:]:
        cn, en = row[:2]
        b.add('t-letters', f'商务信函短语：{cn}', en, '', '5.4 商务信函高频短语')

    # ---- 长难句与段落
    t_long = find_table(blocks, lambda r: r[0][:2] == ['原句', '译文'], '长难句表')
    long_en, long_cn = t_long[1][0], t_long[1][1]
    b.add('t-sentence',
          f'翻译并拆分主谓：{long_en}',
          long_cn,
          '主句：The need ... threatens aid budgets.（“需求”危及“援助预算”）\n'
          '• to spend money decarbonising big developing economies：动词不定式作后置定语，修饰 need。\n'
          '• that already offer citizens reasonable services：定语从句，修饰 economies。\n'
          '• which help pay for things like vaccines and schooling in the poorest parts of Africa：定语从句，修饰 aid budgets。\n'
          '翻译技巧：先译主句，再把两个定语从句拆成并列分句，用“而……”衔接。',
          '6.1 定语从句长难句')
    for row in t_18[1:]:
        cn, en = row[:2]
        b.add('t-sentence', f'政经段落翻译（十八大报告）：{cn}', en, '', '6.2 十八大报告')
    for row in t_20[1:]:
        cn, en = row[:2]
        b.add('t-sentence', f'政经段落翻译（二十大报告）：{cn}', en, '', '6.3 二十大报告')

    # ---- 商务信函 12 要素
    t_elems = find_table(blocks, lambda r: r[0][:3] == ['序号 / 要素', '英文', '说明'], '信函要素表')
    for row in t_elems[1:]:
        no, en, note = row[:3]
        b.add('t-basics', f'信函要素：{no} 的英文与说明？', en, note, '7. 商务信函 12 个构成要素')
    b.add('t-basics',
          '商务信函 12 个要素中哪些是可选项？',
          '第 5、7、11、12 项：经办人姓名或注意事项、事由、缩写名 / 附件 / 抄送、附言。',
          '', '7. 商务信函 12 个构成要素')

    # ---- 单证
    t_docs = find_table(blocks, lambda r: r[0][:2] == ['英文', '中文 / 说明'], '单证表')
    for row in t_docs[1:]:
        en, cn = row[:2]
        b.add('t-docs', f'单证辨析：{en} 是什么？', cn, '', '8.1 常用商务单证 / 票据')

    # ---- 国际组织
    orgs = [
        ('FAO', 'Food and Agriculture Organization of the United Nations', '联合国粮食及农业组织'),
        ('UNESCO', 'United Nations Educational, Scientific and Cultural Organization', '联合国教科文组织'),
        ('ASEAN', 'Association of Southeast Asian Nations', '东盟'),
        ('NATO', 'North Atlantic Treaty Organization', '北约'),
        ('SCO', 'Shanghai Cooperation Organization', '上海合作组织'),
        ('IEA', 'International Energy Agency', '国际能源机构'),
        ('OPEC', 'Organization of Petroleum Exporting Countries', '石油输出国组织'),
        ('IMF', 'International Monetary Fund', '国际货币基金组织'),
        ('WHO', 'World Health Organization', '世界卫生组织'),
        ('WTO', 'World Trade Organization', '世界贸易组织'),
        ('GATT', 'General Agreement on Tariffs and Trade', '关税及贸易总协定'),
        ('APEC', 'Asia-Pacific Economic Cooperation', '亚太经济合作组织'),
        ('G20', 'Group of Twenty', '二十国集团'),
        ('EU', 'European Union', '欧洲联盟'),
        ('GA', 'General Assembly', '联合国大会 / UNGA'),
    ]
    for abbr, full, cn in orgs:
        b.add('t-orgs', f'国际组织：{abbr} 的全称和中文？', f'{full}（{cn}）', '', '8.2 国际组织缩写')

    # ---- 气候与双碳
    climate = [
        ('碳足迹', 'carbon footprint'),
        ('碳达峰', 'carbon peak'),
        ('碳中和', 'carbon neutrality'),
        ('降低能耗', 'reduce energy consumption'),
        ('净零排放', 'net zero emission'),
        ('碳汇', 'carbon sink'),
        ('绿色金融', 'green finance'),
        ('碳交易', 'emissions trading / carbon trading'),
        ('碳抵消', 'carbon offset'),
        ('碳捕集与封存', 'CCS（Carbon Capture and Storage）'),
        ('碳捕集、利用与封存', 'CCUS（Carbon Capture, Utilization and Storage）'),
        ('可再生能源', 'renewable energy'),
    ]
    for cn, en in climate:
        back = ''
        if cn == '碳汇':
            back = '碳汇（carbon sink）：A natural or artificial system, such as forests, oceans, or soil, that absorbs and stores carbon dioxide from the atmosphere, thereby reducing its concentration in the air.'
        b.add('t-climate', f'双碳词汇：{cn}', en, back, '8.3 气候与“双碳”词汇')
    b.add('t-climate',
          'carbon sink（碳汇）的英文定义？',
          'A natural or artificial system, such as forests, oceans, or soil, that absorbs and stores carbon dioxide from the atmosphere, thereby reducing its concentration in the air.',
          '', '8.3 气候与“双碳”词汇')


# ---------------------------------------------------------------- 主流程

def build(docx_path):
    blocks = read_blocks(docx_path)
    b = Builder()
    build_grammar(blocks, b)
    build_vocab(blocks, b)
    build_trans(blocks, b)

    mcqs = parse_mcqs(blocks)
    all_cards = b.cards + mcqs

    # 校验：所有卡片都属于已定义 deck
    deck_ids = {d['id'] for d in DECKS}
    for c in all_cards:
        if c['deck'] not in deck_ids:
            raise RuntimeError(f'未知 deck: {c}')

    # 按 deck 顺序排序并分配稳定 id
    order = {d['id']: i for i, d in enumerate(DECKS)}
    all_cards.sort(key=lambda c: order[c['deck']])  # stable sort 保留组内顺序
    deck_counters = {}
    for c in all_cards:
        deck_counters[c['deck']] = deck_counters.get(c['deck'], 0) + 1
        c['id'] = f"{c['deck']}-{deck_counters[c['deck']]:03d}"

    # 统一字段顺序
    cards = []
    for c in all_cards:
        item = {'id': c['id'], 'deck': c['deck'], 'type': c['type'], 'front': c['front']}
        if c['type'] == 'mcq':
            item['options'] = c['options']
        item['answer'] = c['answer']
        item['back'] = c['back']
        item['source'] = c['source']
        cards.append(item)

    data = {
        'version': '2026-12-27',
        'title': '商务英语期末复习',
        'sections': SECTIONS,
        'decks': DECKS,
        'cards': cards,
    }
    return data


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    root = os.path.dirname(here)
    docx_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(root, 'source', '商务英语期末复习资料.docx')
    out_path = sys.argv[2] if len(sys.argv) > 2 else os.path.join(root, 'js', 'cards-data.js')

    data = build(docx_path)
    payload = json.dumps(data, ensure_ascii=False, indent=1)
    js = ('/* 由 tools/build_cards.py 自动生成，请勿手改。\n'
          '   数据来源：source/商务英语期末复习资料.docx */\n'
          'window.REVIEW_DATA = ' + payload + ';\n')
    with open(out_path, 'w', encoding='utf-8') as f:
        f.write(js)

    # 统计输出
    by_deck = {}
    for c in data['cards']:
        by_deck[c['deck']] = by_deck.get(c['deck'], 0) + 1
    total = len(data['cards'])
    mcq_total = sum(1 for c in data['cards'] if c['type'] == 'mcq')
    print(f'生成 {total} 张卡片（选择题 {mcq_total}，问答/默写 {total - mcq_total}） -> {out_path}')
    for d in data['decks']:
        print(f"  {d['name']:<12} {by_deck.get(d['id'], 0):>3} 张")
    print(f'文件大小：{os.path.getsize(out_path) / 1024:.1f} KB')


if __name__ == '__main__':
    main()
