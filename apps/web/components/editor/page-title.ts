// A page's title in the Pages panel and Export's page list: its place and its name, or its name alone
// while that is still the name a new page in that place gets, so "Page 2" never reads "2. Page 2".
import { format } from '@/lib/i18n/index.ts'

export function pageTitle(words: { numbered: string; newName: string }, n: number, name: string): string {
  return name === format(words.newName, { n }) ? name : format(words.numbered, { n, name })
}
