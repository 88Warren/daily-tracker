import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'

afterEach(() => {
  getDb().prepare("DELETE FROM books WHERE title LIKE 'TEST %'").run()
})

async function addBook(body: Record<string, unknown>) {
  const res = await request(app).post('/api/books').send({ title: 'TEST book', status: 'Finished', ...body })
  expect(res.status).toBe(201)
  return res.body as { id: number }
}

describe('PUT /api/books/:id', () => {
  it('edits title, author, format and finished date', async () => {
    const book = await addBook({ author: 'A. Author', finished_at: '2026-03-01' })
    const res = await request(app)
      .put(`/api/books/${book.id}`)
      .send({ title: 'TEST renamed', author: 'B. Writer', format: 'Audiobook', finished_at: '2026-03-09' })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ title: 'TEST renamed', author: 'B. Writer', format: 'Audiobook', finished_at: '2026-03-09' })
  })

  it('leaves fields you did not send alone', async () => {
    const book = await addBook({ author: 'A. Author', finished_at: '2026-03-01' })
    const res = await request(app).put(`/api/books/${book.id}`).send({ title: 'TEST only title' })
    expect(res.body).toMatchObject({ title: 'TEST only title', author: 'A. Author', finished_at: '2026-03-01' })
  })

  it('clears the author when sent an empty string', async () => {
    const book = await addBook({ author: 'A. Author' })
    const res = await request(app).put(`/api/books/${book.id}`).send({ author: '' })
    expect(res.body.author).toBeNull()
  })

  it('rejects an empty title or an unknown format, and 404s on unknown books', async () => {
    const book = await addBook({})
    expect((await request(app).put(`/api/books/${book.id}`).send({ title: '  ' })).status).toBe(400)
    expect((await request(app).put(`/api/books/${book.id}`).send({ format: 'Comic' })).status).toBe(400)
    expect((await request(app).put('/api/books/999999').send({ title: 'x' })).status).toBe(404)
  })
})
