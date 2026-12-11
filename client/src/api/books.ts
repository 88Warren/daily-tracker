import api from './client'
import type { Book, BooksResponse } from '../types'

export async function getBooks(): Promise<BooksResponse> {
  const res = await api.get<BooksResponse>('/books')
  return res.data
}

export async function addBook(payload: {
  title: string
  author?: string
  format?: string
  status?: string
  started_at?: string
  finished_at?: string
}): Promise<Book> {
  const res = await api.post<Book>('/books', payload)
  return res.data
}

export async function updateBook(id: number, payload: Partial<{
  title: string
  author: string
  format: string
  status: string
  started_at: string
  finished_at: string
  sort_order: number
}>): Promise<Book> {
  const res = await api.put<Book>(`/books/${id}`, payload)
  return res.data
}

export async function deleteBook(id: number): Promise<void> {
  await api.delete(`/books/${id}`)
}
