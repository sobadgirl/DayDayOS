import { describe, expect, it } from 'vitest'
import {
  compileFormula, FormulaError, formatFormulaValue, FORMULA_FUNCTIONS,
  type DateValue, type FormulaContext, type FormulaValue, type PageRef,
} from '../src/features/bases/formula'

const page = (path: string): PageRef => ({ kind: 'page', path })
const day = (year: number, month: number, date: number): DateValue => ({ kind: 'date', at: new Date(year, month - 1, date), hasTime: false })
const self = page('项目/官网.md')
const tasks = [page('任务/设计.md'), page('任务/开发.md'), page('任务/上线.md')]

const data = new Map<string, Map<string, FormulaValue>>([
  [self.path, new Map<string, FormulaValue>([
    ['名称', '官网'], ['价格', 12.5], ['数量', 4], ['空数字', null], ['完成', false],
    ['标签', ['前端', '设计']], ['任务', tasks], ['空关联', []], ['日期', day(2026, 12, 20)], ['父项', null],
  ])],
  [tasks[0].path, new Map<string, FormulaValue>([['状态', '完成'], ['工时', 3], ['截止', day(2026, 12, 10)]])],
  [tasks[1].path, new Map<string, FormulaValue>([['状态', '进行中'], ['工时', 5], ['截止', day(2026, 12, 25)]])],
  [tasks[2].path, new Map<string, FormulaValue>([['状态', '完成'], ['工时', null], ['截止', null]])],
])

/* 2026-12-16 是星期三。 */
const context: FormulaContext = {
  self,
  now: new Date(2026, 11, 16, 15, 30, 45),
  prop: (target, name) => data.get(target.path)?.get(name),
  title: target => target.path.split('/').at(-1)!.replace(/\.md$/, ''),
}

const run = (source: string) => compileFormula(source).evaluate(context)
const show = (source: string) => formatFormulaValue(run(source), context.title)

function failure(source: string) {
  try {
    run(source)
  } catch (error) {
    expect(error).toBeInstanceOf(FormulaError)
    return error as FormulaError
  }
  throw new Error(`应该报错：${source}`)
}

/** 每行是「公式 → 结果」。 */
const check = (cases: [string, FormulaValue][]) => {
  for (const [source, expected] of cases) expect(run(source), source).toEqual(expected)
}

describe('语法与运算符', () => {
  it('优先级与结合性', () => check([
    ['1 + 2 * 3', 7], ['(1 + 2) * 3', 9], ['10 - 4 - 3', 3], ['24 / 4 / 2', 3], ['10 % 4 + 1', 3],
    ['2 ^ 3 ^ 2', 512], ['-2 ^ 2', -4], ['(-2) ^ 2', 4], ['2 ^ -1', 0.5], ['2 * 3 ^ 2', 18],
    ['1 + 2 == 3', true], ['1 < 2 and 3 > 2 or false', true], ['false or true and false', false],
    ['not false and false', false], ['!(1 >= 2) && 1 <= 1 || false', true], ['1 != 2', true],
    ['true ? 1 : false ? 2 : 3', 1], ['false ? 1 : false ? 2 : 3', 3], ['1 > 0 ? "是" : "否"', '是'], ['true ? false ? 1 : 2 : 3', 2],
  ]))

  it('字面量、转义、注释与换行', () => check([
    ['1.5e2 + .5', 150.5], ['"a\\nb"', 'a\nb'], ["'it\\'s'", "it's"], ['"\\"q\\""', '"q"'], ['"\\d+"', '\\d+'], ['"\\u4e2d"', '中'],
    ['[1, "a", true, []]', [1, 'a', true, []]], ['/* 注释 */ 1 +\n  2 /* 尾 */', 3],
  ]))

  it('+ 在任一侧是文本时拼接', () => check([
    ['"a" + 1', 'a1'], ['1 + "a"', '1a'], ['1 + 2 + "a"', '3a'], ['"总计" + prop("空数字")', '总计'], ['"" + true', 'true'],
    ['"到期：" + prop("日期")', '到期：2026年12月20日'], ['"任务：" + prop("任务").first()', '任务：设计'],
  ]))

  it('类型不同不相等，页面按路径、日期按时间、列表逐项比较', () => check([
    ['1 == "1"', false], ['[1, [2]] == [1, [2]]', true], ['prop("任务").first() == prop("任务").at(0)', true],
    ['prop("任务").first() == "设计"', false], ['today() == parseDate("2026-12-16")', true], ['"b" > "a"', true], ['today() < now()', true],
  ]))
})

describe('空值', () => {
  it('空数字参与运算得空，比较为假', () => check([
    ['prop("空数字") + 1', null], ['prop("空数字") * prop("价格")', null], ['-prop("空数字")', null], ['abs(prop("空数字"))', null],
    ['prop("空数字") > 1', false], ['prop("空数字") <= 1', false], ['prop("空数字") == ""', true], ['prop("空数字") == 0', false],
  ]))

  it('empty() 同 Notion', () => {
    check(['""', '0', 'false', '[]', 'prop("空数字")', 'prop("空关联")'].map(value => [`empty(${value})`, true]))
    check(['"a"', '1', 'true', '[0]', 'today()', 'prop("任务").first()'].map(value => [`empty(${value})`, false]))
  })

  it('空值传给函数不报错', () => check([
    ['length(prop("空数字"))', 0], ['prop("父项").prop("状态")', null], ['prop("空关联").first()', null], ['prop("空数字").map(current)', []],
    ['dateAdd(prop("空数字"), 1, "days")', null], ['formatDate(prop("空数字"), "YYYY")', ''], ['year(prop("空数字"))', null], ['toNumber("abc")', null],
  ]))
})

describe('逻辑与变量', () => {
  it('if / ifs，且只计算用到的分支', () => check([
    ['if(true, 1, 2)', 1], ['if(prop("完成"), "a")', null], ['if(false, prop("不存在"), 2)', 2],
    ['ifs(false, 1, true, 2, prop("不存在"))', 2], ['ifs(false, 1, false, 2, 3)', 3], ['ifs(false, 1, false, 2)', null],
    ['false and prop("不存在")', false], ['true or prop("不存在")', true],
  ]))

  it('let / lets，支持中文变量名和遮蔽', () => check([
    ['let(x, 2, x * x)', 4], ['lets(a, 2, b, a + 3, a * b)', 10],
    ['let(总价, prop("价格") * prop("数量"), "¥" + 总价)', '¥50'],
    ['let(x, 1, let(x, x + 1, x) + x)', 3], ['let(n, 10, [1, 2].map(current + n))', [11, 12]],
  ]))
})

describe('属性与关联', () => {
  it('中文属性名', () => check([['prop("价格") * prop("数量")', 50], ['prop(\'名称\')', '官网'], ['prop("标签").join("/")', '前端/设计']]))

  it('沿关联取属性，current 和 index 可用', () => check([
    ['prop("任务").map(current.prop("状态"))', ['完成', '进行中', '完成']],
    ['prop("任务").filter(current.prop("状态") == "完成").length()', 2],
    ['prop("任务").map(current.prop("工时")).sum()', 8],
    ['round(prop("任务").filter(current.prop("状态") == "完成").length() / prop("任务").length() * 100)', 67],
    ['prop("任务").find(current.prop("状态") == "进行中").prop("工时")', 5],
    ['prop(prop("任务").at(1), "工时")', 5],
    ['map(prop("任务"), index)', [0, 1, 2]],
    ['[10, 20].map(current + index)', [10, 21]],
    ['[[1, 2], [3]].map(current.map(current * 10))', [[10, 20], [30]]],
    ['[1, 2].map(let(outer, current, [10].map(current + outer)))', [[11], [12]]],
  ]))

  it('页面显示标题，id() 给路径', () => {
    expect(show('prop("任务")')).toBe('设计, 开发, 上线')
    expect(run('id()')).toBe(self.path)
    expect(run('prop("任务").first().id()')).toBe('任务/设计.md')
  })

  it('references 收集写明的属性名并去重', () => {
    expect(compileFormula('prop("任务").map(current.prop("状态")) + [prop("价格"), prop("价格")]').references).toEqual(['任务', '状态', '价格'])
    expect(compileFormula('let(n, "价格", prop(n)) + "prop(\\"假\\")"').references).toEqual([])
  })

  it('同一份编译结果可对不同上下文求值', () => {
    const compiled = compileFormula('prop("工时") * 2')
    expect(compiled.evaluate({ ...context, self: tasks[0] })).toBe(6)
    expect(compiled.evaluate({ ...context, self: tasks[1] })).toBe(10)
  })
})

describe('文本函数', () => {
  it('链式调用', () => check([
    ['"  Abc ".trim().lower().replace("a", "z")', 'zbc'], ['upper("abc")', 'ABC'], ['length("中文ab")', 4],
    ['"Notion".substring(0, 3)', 'Not'], ['substring("Notion", 3)', 'ion'],
    ['contains("Notion", "ot")', true], ['"Notion".contains("x")', false],
    ['repeat("ab", 3)', 'ababab'], ['padStart("5", 3, "0")', '005'], ['padStart(5, 2, "0")', '05'], ['padEnd("a", 3, ".")', 'a..'],
    ['split("a,b,c", ",")', ['a', 'b', 'c']], ['split("", ",")', []],
  ]))

  it('正则', () => check([
    ['test("Notion 2.0", "\\\\d")', true], ['test("abc", "^b")', false],
    ['match("Notion 2.0 v10", "\\d+")', ['2', '0', '10']], ['match("abc", "x")', []],
    ['replace("a-a-a", "a", "b")', 'b-a-a'], ['replaceAll("a-a-a", "a", "b")', 'b-b-b'],
    ['replaceAll("2026-12-16", "(\\d+)-(\\d+)-(\\d+)", "$3/$2/$1")', '16/12/2026'],
  ]))

  it('转换与样式', () => check([
    ['format(12.5)', '12.5'], ['format([1, "a"])', '1, a'], ['toNumber("3.5") + 1', 4.5], ['toNumber(true)', 1], ['toNumber("")', null],
    ['style("a", "b", "red")', 'a'], ['unstyle(style("a", "b"), "b")', 'a'], ['link("官网", "https://example.com")', '官网'],
  ]))
})

describe('列表函数', () => {
  it('取项与切片', () => check([
    ['[1, 2, 3].at(1)', 2], ['[1, 2, 3].at(5)', null], ['[1, 2, 3].at(-1)', null], ['first([1, 2])', 1], ['last([1, 2])', 2], ['last([])', null],
    ['slice([1, 2, 3, 4], 1, 3)', [2, 3]], ['[1, 2, 3].slice(1)', [2, 3]],
  ]))

  it('组合、排序、查找', () => check([
    ['concat([1], [2, 3], [])', [1, 2, 3]], ['[3, 1, 10, 2].sort()', [1, 2, 3, 10]], ['["b", "a"].sort()', ['a', 'b']],
    ['[1, 2, 3].reverse()', [3, 2, 1]], ['[3, 1, 2].sort().reverse().join("-")', '3-2-1'],
    ['find([1, 2, 3], current > 1)', 2], ['find([1], current > 5)', null], ['findIndex([1, 2, 3], current == 3)', 2], ['findIndex([1], false)', -1],
    ['some([1, 2], current > 1)', true], ['every([1, 2], current > 1)', false], ['every([], false)', true],
    ['unique([1, 2, 1, "1"])', [1, 2, '1']], ['includes(prop("标签"), "设计")', true], ['prop("标签").includes("后端")', false],
    ['flat([[1, 2], [3, [4]], 5])', [1, 2, 3, 4, 5]], ['["a", "b"].join(", ")', 'a, b'], ['length([1, 2, 3])', 3],
  ]))

  it('按表达式排序，空值排最后；不改原列表', () => {
    expect(show('prop("任务").sort(current.prop("截止"))')).toBe('设计, 开发, 上线')
    expect(show('prop("任务").sort(current.prop("工时") * -1)')).toBe('开发, 设计, 上线')
    expect(show('prop("任务").reverse()')).toBe('上线, 开发, 设计')
    expect(show('prop("任务")')).toBe('设计, 开发, 上线')
  })
})

describe('数学函数', () => {
  it('聚合接受多个参数或列表，忽略空值', () => check([
    ['sum(1, 2, 3)', 6], ['sum([1, 2], 3, prop("空数字"))', 6], ['[].sum()', 0], ['mean([1, 2, 3, 4])', 2.5], ['mean([])', null],
    ['median(5, 1, 3)', 3], ['median([4, 1, 3, 2])', 2.5], ['min([3, 1, 2])', 1], ['max(3, [9, 2])', 9], ['min([])', null],
  ]))

  it('单值函数', () => check([
    ['abs(-3)', 3], ['round(2.5)', 3], ['round(1.005, 2)', 1.01], ['round(3.14159, 3)', 3.142], ['round(1234, -2)', 1200],
    ['round(0.0000001234, 9)', 1.23e-7], ['ceil(1.2)', 2], ['floor(-1.2)', -2], ['sqrt(16)', 4], ['cbrt(27)', 3], ['exp(0)', 1],
    ['ln(e())', 1], ['log10(1000)', 3], ['log2(8)', 3], ['sign(-5)', -1], ['pi()', Math.PI], ['sqrt(-1)', null], ['0 / 0', null],
  ]))

  it('数字显示', () => {
    expect(show('0.1 + 0.2')).toBe('0.3')
    expect(show('1 / 0')).toBe('∞')
    expect(show('-1 / 0')).toBe('-∞')
    expect(show('1234567')).toBe('1234567')
  })
})

describe('日期函数', () => {
  it('当前时间与各部分', () => {
    expect(run('now()')).toEqual({ kind: 'date', at: context.now, hasTime: true })
    expect(run('today()')).toEqual(day(2026, 12, 16))
    check([
      ['year(now())', 2026], ['month(now())', 12], ['date(now())', 16], ['day(now())', 3], ['day(parseDate("2026-12-20"))', 7],
      ['hour(now())', 15], ['minute(now())', 30], ['week(parseDate("2027-01-01"))', 53], ['week(parseDate("2027-01-04"))', 1],
    ])
  })

  it('加减', () => {
    expect(run('dateAdd(parseDate("2027-01-31"), 1, "months")')).toEqual(day(2027, 2, 28))
    expect(run('dateAdd(parseDate("2028-02-29"), 1, "years")')).toEqual(day(2029, 2, 28))
    expect(run('today().dateSubtract(2, "weeks")')).toEqual(day(2026, 12, 2))
    expect(run('dateAdd(today(), 1, "quarters")')).toEqual(day(2027, 3, 16))
    expect(run('dateAdd(today(), 1, "day")')).toEqual(day(2026, 12, 17))
    expect(show('dateAdd(today(), 90, "minutes")')).toBe('2026年12月16日 01:30')
    expect(show('dateSubtract(now(), 1, "hours")')).toBe('2026年12月16日 14:30')
  })

  it('间隔向零取整', () => check([
    ['dateBetween(prop("日期"), today(), "days")', 4], ['dateBetween(today(), prop("日期"), "days")', -4],
    ['dateBetween(parseDate("2027-01-15"), today(), "months")', 0], ['dateBetween(parseDate("2027-01-16"), today(), "months")', 1],
    ['dateBetween(parseDate("2027-02-28"), parseDate("2027-01-31"), "months")', 1], ['dateBetween(parseDate("2027-01-31"), parseDate("2027-02-28"), "months")', -1],
    ['dateBetween(parseDate("2029-12-15"), today(), "years")', 2], ['dateBetween(parseDate("2027-06-16"), today(), "quarters")', 2],
    ['dateBetween(parseDate("2026-12-29"), today(), "weeks")', 1], ['dateBetween(now(), today(), "hours")', 15], ['dateBetween(now(), today(), "minutes")', 930],
  ]))

  it('格式化与解析', () => {
    check([
      ['formatDate(now(), "YYYY-MM-DD HH:mm:ss")', '2026-12-16 15:30:45'], ['formatDate(now(), "YY M D H m s")', '26 12 16 15 30 45'],
      ['formatDate(now(), "MMMM Do, YYYY")', 'December 16th, 2026'], ['formatDate(now(), "dddd ddd MMM")', 'Wednesday Wed Dec'],
      ['formatDate(now(), "hh:mm A")', '03:30 PM'], ['formatDate(today(), "h a [at] YYYY年")', '12 am at 2026年'],
      ['timestamp(parseDate("2026-01-01T00:00:00Z"))', Date.UTC(2026, 0, 1)], ['timestamp(parseDate("2026-01-01T08:00+08:00"))', Date.UTC(2026, 0, 1)],
      ['timestamp(fromTimestamp(1000))', 1000],
    ])
    expect(run('parseDate("2026-03-05 09:07")')).toEqual({ kind: 'date', at: new Date(2026, 2, 5, 9, 7), hasTime: true })
    expect(show('prop("日期")')).toBe('2026年12月20日')
  })

  it('日期范围', () => {
    expect(run('dateRange(today(), prop("日期"))')).toEqual({ kind: 'range', start: new Date(2026, 11, 16), end: new Date(2026, 11, 20) })
    expect(run('dateStart(dateRange(today(), prop("日期")))')).toEqual(day(2026, 12, 16))
    expect(run('dateEnd(dateRange(today(), prop("日期")))')).toEqual(day(2026, 12, 20))
    expect(run('dateEnd(today())')).toEqual(day(2026, 12, 16))
    expect(show('dateRange(today(), prop("日期"))')).toBe('2026年12月16日 → 2026年12月20日')
    expect(show('dateAdd(dateRange(today(), prop("日期")), 1, "days")')).toBe('2026年12月17日 → 2026年12月21日')
    expect(show('formatDate(dateRange(today(), prop("日期")), "M/D")')).toBe('12/16 → 12/20')
    expect(run('dateRange(today(), prop("空数字"))')).toBe(null)
  })
})

describe('错误信息', () => {
  it('语法错误带位置', () => {
    const cases: [string, RegExp, number][] = [
      ['', /公式是空的/, 0], ['1 +', /公式不完整/, 3], ['(1 + 2', /缺少“\)”/, 6], ['1 2', /多余的内容“2”/, 2], ['"abc', /缺少结束引号/, 0],
      ['1 = 1', /==/, 2], ['（1）', /英文半角/, 0], ['1 @ 2', /无法识别的字符/, 2], ['"a".length', /需要括号/, 4], ['true ? 1', /缺少“:”/, 8],
      ['and 1', /前面缺少内容/, 0],
    ]
    for (const [source, message, position] of cases) {
      const error = failure(source)
      expect(error.message, source).toMatch(message)
      expect(error.position, source).toBe(position)
    }
  })

  it('编译期检查函数名、参数个数和变量', () => {
    const cases: [string, RegExp, number][] = [
      ['foo(1)', /没有名为“foo”的函数/, 0], ['1 + abs(1, 2)', /abs\(\) 需要 1 个参数，这里有 2 个/, 4], ['"a".nope()', /没有名为“nope”/, 4],
      ['x + 1', /未知的名称“x”；引用属性请写 prop\("x"\)/, 0], ['pi + 1', /请写成 pi\(\)/, 0], ['current', /未知的名称/, 0],
      ['[1].map()', /map\(\) 需要 2 个参数/, 4], ['let(1, 2, 3)', /变量名/, 4], ['lets(a, 1, b, 2)', /写法是/, 0], ['let(a, a, 1)', /未知的名称“a”/, 7],
      ['if(true)', /需要 2–3 个参数/, 0],
    ]
    for (const [source, message, position] of cases) {
      expect(() => compileFormula(source), source).toThrow(FormulaError)
      const error = failure(source)
      expect(error.message, source).toMatch(message)
      expect(error.position, source).toBe(position)
    }
  })

  it('求值错误指向出错的节点', () => {
    const cases: [string, RegExp, number][] = [
      ['prop("不存在")', /找不到属性“不存在”/, 0], ['1 + prop("名称") * 2', /“\*”只能用于数字，这里是文本/, 15],
      ['today() + 1', /dateAdd/, 8], ['-"a"', /只能用于数字/, 0], ['1 > "a"', /不能比较数字和文本/, 2],
      ['prop("任务").prop("状态")', /请先用 first\(\)/, 11], ['prop("价格").map(current)', /map\(\) 需要列表，这里是数字/, 11],
      ['sum("a")', /需要数字/, 0], ['length(1)', /需要文本或列表/, 0], ['year("2026")', /parseDate/, 0],
      ['parseDate("2026-02-30")', /无法识别的日期/, 0], ['dateAdd(today(), 1, "decades")', /时间单位/, 0],
      ['test("a", "(")', /正则表达式/, 0], ['repeat("a", -1)', /负数/, 0], ['repeat("a", 100000000)', /太长/, 0],
      ['toNumber([1])', /不能转换列表/, 0], ['fromTimestamp(1 / 0)', /超出/, 0],
    ]
    for (const [source, message, position] of cases) {
      const error = failure(source)
      expect(error.message, source).toMatch(message)
      expect(error.position, source).toBe(position)
    }
  })

  it('过深的公式给出公式错误而不是栈溢出', () => {
    expect(failure(`${'('.repeat(5000)}1${')'.repeat(5000)}`).message).toMatch(/嵌套太深/)
    expect(failure(Array(100_000).fill('1').join('+')).message).toMatch(/嵌套过深/)
  })
})

describe('安全', () => {
  const names = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', 'prototype']

  it('原型上的名字不能当函数或变量用', () => {
    for (const name of names) {
      expect(failure(`${name}()`).message, name).toMatch(/没有名为/)
      expect(failure(`"a".${name}()`).message, name).toMatch(/没有名为/)
      expect(failure(name).message, name).toMatch(/未知的名称/)
      expect(FORMULA_FUNCTIONS.some(item => item.name === name)).toBe(false)
    }
  })

  it('用户自己定义的同名变量只是普通变量', () => check([['let(constructor, 1, constructor + 1)', 2], ['let(__proto__, 3, __proto__)', 3]]))

  it('宿主返回的非公式值被拒绝', () => {
    const plain: Record<string, FormulaValue> = {}
    const loose: FormulaContext = { ...context, prop: (_, name) => plain[name] }
    for (const name of ['constructor', 'toString', '__proto__']) {
      expect(() => compileFormula(`prop("${name}")`).evaluate(loose), name).toThrow(/不能在公式里使用/)
    }
  })
})

describe('函数清单', () => {
  it('覆盖支持的函数，每个都有签名和中文说明', () => {
    const expected = `if ifs empty length format toNumber contains test match replace replaceAll lower upper trim substring repeat padStart padEnd
      join split concat sort reverse map filter find findIndex some every at first last slice unique includes flat sum mean median min max
      abs round ceil floor sqrt cbrt exp ln log10 log2 sign pi e now today minute hour day date week month year dateAdd dateSubtract
      dateBetween timestamp fromTimestamp formatDate parseDate dateRange dateStart dateEnd id style unstyle link prop let lets`.split(/\s+/)
    expect(FORMULA_FUNCTIONS.map(item => item.name).sort()).toEqual(expected.sort())
    for (const item of FORMULA_FUNCTIONS) {
      expect(item.signature.startsWith(`${item.name}(`), item.name).toBe(true)
      expect(item.summary, item.name).toMatch(/[一-龥]/)
    }
  })
})
