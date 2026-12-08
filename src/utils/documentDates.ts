import { NodeType, type GongwenAST } from '../types/ast'
import type { SpecialOptionsConfig } from '../types/documentConfig'

const shanghaiDate = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  calendar: 'gregory',
  numberingSystem: 'latn',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
})

export function formatShanghaiDocumentDate(now = new Date()): string {
  const parts = shanghaiDate.formatToParts(now)
  const value = (type: 'year' | 'month' | 'day') => Number(parts.find((part) => part.type === type)?.value)
  return `${value('year')}年${value('month')}月${value('day')}日`
}

// 公文日期是日历值，不经过本地时区转换。
export function normalizeDocumentDate(text: string): string | null {
  const match = /^(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日$/.exec(text.trim())
  if (!match) return null
  const [, yearText, monthText, dayText] = match
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const monthLengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  if (!year || month < 1 || month > 12 || day < 1 || day > monthLengths[month - 1]) return null
  return `${yearText}年${month}月${day}日`
}

export function readTitleDate(text: string): string | null {
  const trimmed = text.trim()
  const wrapped = /^(?:（(.*)）|\((.*)\))$/.exec(trimmed)
  return normalizeDocumentDate(wrapped ? (wrapped[1] ?? wrapped[2]) : trimmed)
}

export function ensureTitleDateParentheses(text: string): string {
  const date = readTitleDate(text)
  return date ? `（${date}）` : text
}

const PERSON_NAME = /^\p{Script=Han}{2,4}(?:[·・]\p{Script=Han}{1,6})?$/u
const SPEECH_SALUTATION = /^(?:尊敬的|各位|同志们|大家).{0,45}[：:！!]$/

const SPEECH_TITLE = /\n[—–-]|(?:发言稿?|讲话稿?|致辞|交流发言)$/u

export function isSpeakerBeforeSalutation(title: string, candidate: string, next: string, enabled: boolean) {
  return (enabled || SPEECH_TITLE.test(title)) && PERSON_NAME.test(candidate) &&
    !/(?:发言|讲话|致辞|报告|通知|方案|体会|意见|总结|要求|措施|安排)$/.test(candidate) &&
    SPEECH_SALUTATION.test(next)
}

export function readTitleByline(text: string): string | null {
  const wrapped = /^(?:（(.*)）|\((.*)\))$/.exec(text.trim())
  const content = (wrapped ? wrapped[1] ?? wrapped[2] : text).trim()
  // Without outer parentheses, require a separator between the name and date.
  const match = (wrapped ? /^(.+?)\s*(\d{4}.*日)$/u : /^(.+?)(?:\s+|(?=[（(]))(.+)$/u).exec(content)
  if (!match || !PERSON_NAME.test(match[1])) return null
  const date = readTitleDate(match[2])
  return date ? `（${match[1]} ${date}）` : null
}

export function getTitleMetadataIndices({ title, body }: GongwenAST, enabled: boolean, honorEditedLayout = true): { name: number; date: number; byline?: number } {
  const none = { name: -1, date: -1 }
  const editedName = body.findIndex((node) => node.bylineRole === 'name')
  const editedDate = body.findIndex((node) => node.bylineRole === 'date')
  if (honorEditedLayout && (editedName >= 0 || editedDate >= 0)) return { name: editedName, date: editedDate }
  if (!title) return none
  const name = body.findIndex((node) => node.content.trim() !== '')
  if (name < 0) return none
  const nameText = body[name].content.trim()
  const hasSpeechHeading = SPEECH_TITLE.test(title.content)
  const hasSalutationAfter = (index: number) => {
    const next = body.find((node, i) => i > index && node.content.trim())
    return !!next && SPEECH_SALUTATION.test(next.content.trim())
  }
  if (readTitleDate(nameText) && (enabled || hasSpeechHeading) && hasSalutationAfter(name))
    return { ...none, date: name }
  if (body[name].type !== NodeType.PARAGRAPH && body[name].type !== NodeType.SIGNATURE) return none
  const nextText = body.slice(name + 1).find(node => node.content.trim())?.content.trim() ?? ''
  if (isSpeakerBeforeSalutation(title.content, nameText, nextText, enabled)) return { ...none, name }
  if (readTitleByline(nameText) && (enabled || (hasSpeechHeading && hasSalutationAfter(name)))) {
    return { ...none, byline: name }
  }
  if (nameText.length > 24 || /[。！？；：，、!?;:,]/.test(nameText)) return none
  const date = body.findIndex((node, index) => index > name && node.content.trim() !== '')
  if (date < 0 || !readTitleDate(body[date].content)) return none
  if (!enabled && !(hasSpeechHeading && PERSON_NAME.test(nameText) && hasSalutationAfter(date))) return none
  return { name, date }
}

/** 文末识别到成文日期时，设置中的日期仅作为备用。 */
function hasClosingDate({ title, body }: GongwenAST, enabled: boolean): boolean {
  const { date } = getTitleMetadataIndices({ title, body }, enabled)
  for (let index = body.length - 1; index >= 0; index--) {
    const node = body[index]
    if (node.content.trim() && node.type !== NodeType.ATTACHMENT) {
      return index !== date && node.type === NodeType.DATE
    }
  }
  return false
}

export function getSupplementalSignature(ast: GongwenAST, options: SpecialOptionsConfig) {
  const speech = getTitleMetadataIndices(ast, false, false)
  if ((speech.date >= 0 || speech.byline !== undefined) && !options.signatureName.trim()) {
    return { name: '', date: '' }
  }
  if (hasClosingDate(ast, options.hasTitleNameDate)) return { name: '', date: '' }
  return {
    name: options.signatureName.trim(),
    date: normalizeDocumentDate(options.signatureDate) ?? options.signatureDate.trim(),
  }
}
