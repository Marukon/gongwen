import { lexer, type Token, type MarkedToken } from 'marked'
import { autoFixDocumentText, type TextFixOptions } from './sanitize'

/** Markdown removal is an explicit source edit, never part of live preview. */
export function cleanSourceText(source: string, options: TextFixOptions) {
  let markdownCount = 0
  // Keep literal code and URLs outside punctuation, spacing and line-break cleanup.
  let marker = '\uE000'
  while (source.includes(marker)) marker += '\uE000'
  const literals: string[] = []
  const protect = (value: string) => marker + (literals.push(value) - 1) + '\uE001'
  const usedLinks = new Set<string>()
  const definitions = new Map<number, string>()
  function inline(tokens: Token[]): string {
    return tokens.map(token => {
      const t = token as MarkedToken
      switch (t.type) {
        case 'strong': case 'em': case 'del':
          markdownCount++
          return inline(t.tokens)
        case 'codespan': case 'escape':
          markdownCount++
          return protect(t.text)
        case 'br':
          markdownCount++
          return '\n'
        case 'link': case 'image': {
          const label = t.tokens ? inline(t.tokens) : t.text
          usedLinks.add(t.href)
          if (t.raw === label) return protect(t.raw)
          markdownCount++
          return label && label !== t.href ? label + '（' + protect(t.href) + '）' : protect(t.href)
        }
        case 'checkbox':
          markdownCount++
          return t.checked ? '☑ ' : '☐ '
        case 'text':
          if (t.tokens) return inline(t.tokens)
          // Chinese emphasis is often immediately followed by the next Chinese word.
          return t.raw.replace(/(?<![\w_])(_{1,2})([\p{Script=Han}]+)\1(?=[\p{Script=Han}])/gu, (_, _mark, word: string) => {
            markdownCount++
            return word
          })
        default: return t.raw
      }
    }).join('')
  }
  const parts: {text: string; literal?: boolean}[] = []
  function blocks(tokens: Token[], prefix = '') {
    for (const token of tokens) {
      const t = token as MarkedToken
      // Blank separation belongs to the source when line-break cleanup is off.
      const ending = t.raw.match(/\n+$/)?.[0] ?? ''
      let text = ''
      let literal = false
      switch (t.type) {
        case 'heading':
          markdownCount++
          text = inline(t.tokens)
          break
        case 'paragraph': case 'text':
          text = t.tokens ? inline(t.tokens) : t.text
          break
        case 'blockquote':
          markdownCount++
          blocks(t.tokens, prefix)
          prefix = ''
          if (ending && !parts.at(-1)?.text.endsWith('\n')) parts.push({text:ending})
          continue
        case 'list':
          for (const item of t.items) {
            markdownCount++
            const label = t.ordered ? item.raw.trimStart().match(/^\d+[.)]/)?.[0] + ' ' : ''
            blocks(item.tokens, label)
            if (!parts.at(-1)?.text.endsWith('\n')) parts.push({text:'\n'})
          }
          if (!ending && parts.at(-1)?.text === '\n') parts.pop()
          continue
        case 'checkbox':
          prefix += inline([t])
          continue
        case 'code':
          if (t.codeBlockStyle === 'indented') { parts.push({text:protect(t.raw),literal:true}); continue }
          markdownCount++
          text = protect(t.text)
          literal = true
          break
        case 'table':
          markdownCount++
          text = [t.header,...t.rows].map(row => row.map((cell: { tokens: Token[] }) => inline(cell.tokens)).join('　')).join('\n')
          literal = true
          break
        case 'def':
          markdownCount++
          definitions.set(parts.length, t.href)
          parts.push({text:ending})
          continue
        case 'hr': markdownCount++; break
        default: parts.push({text:t.raw}); continue
      }
      parts.push({text:prefix + text + ending,literal})
      prefix = ''
    }
  }
  blocks(lexer(source))
  for (const [index, href] of definitions) {
    if (!usedLinks.has(href)) parts[index].text = protect(href) + parts[index].text
  }
  if (!markdownCount) return {...autoFixDocumentText(source, options), markdownCount}
  const result = {text:'', count:markdownCount, markdownCount, punctuationCount:0, whitespaceCount:0, lineBreakCount:0}
  // Clean each structural block separately so lists and headings cannot run together.
  result.text = parts.map(p => {
    if (p.literal) return p.text
    if (!p.text.trim()) return p.text
    const end = p.text.match(/\n+$/)?.[0] ?? ''
    const fixed = autoFixDocumentText(end ? p.text.slice(0,-end.length) : p.text, options)
    result.count += fixed.count
    result.punctuationCount += fixed.punctuationCount
    result.lineBreakCount += fixed.lineBreakCount
    result.whitespaceCount += fixed.whitespaceCount
    return fixed.text + end
  }).join('')
  if (options.removeMeaninglessLineBreaks) result.text = result.text.replace(/\n{2,}/g, '\n').replace(/^\n|\n$/g,'')
  result.text = result.text.replace(new RegExp(marker + '(\\d+)\uE001', 'g'), (_, i: string) => literals[Number(i)])
  return result
}
