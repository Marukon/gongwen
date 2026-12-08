import { expect, it } from 'vitest'
import { cleanSourceText } from './cleanSourceText'
import { DEFAULT_CONFIG } from '../types/documentConfig'
const clean = (s: string) => cleanSourceText(s, DEFAULT_CONFIG.textFixOptions).text
it('清理标题、列表及嵌套强调，保留公文层次和数字', () => {
  expect(clean('# 情况说明\n\n## 一、工作情况\n- **一是**落实\n- _二是_检查\n\n> 请审示。')).toBe('情况说明\n一、工作情况\n一是落实\n二是检查\n请审示。')
  expect(clean('1. 第一项\n3. 第三项')).toBe('1. 第一项\n3. 第三项')
})
it('保留正文符号、链接地址和代码内容', () => {
  expect(clean('C# 与 A_B，2 * 3 = 6。')).toBe('C# 与 A_B，2 * 3 = 6。')
  expect(clean('[原文](https://a.cn/a_b?q=1)')).toBe('原文（https://a.cn/a_b?q=1）')
  expect(clean('~~~txt\n**原样**\n\nx = 3 * 4\n~~~')).toBe('**原样**\n\nx = 3 * 4')
})

it('引用链接的定义在前或在后，都只保留一个网址', () => {
  const link = '[办文指南][手册]', def = '[手册]: https://example.cn/guide'
  for (const raw of [[link,def],[def,link]]) expect(clean(raw.join('\n\n'))).toBe('办文指南（https://example.cn/guide）')
})
it('有序列表中的引用保留原编号', () => {
  expect(clean('1. > 先登记。\n3. 再流转。')).toBe('1. 先登记。\n3. 再流转。')
})
