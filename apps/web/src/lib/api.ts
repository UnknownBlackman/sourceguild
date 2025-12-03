export const NEXT_PUBLIC_API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'

// API client will be expanded in Session 1 Part B
export const apiClient = {
  get: async (url: string) => {
    const response = await fetch(`${NEXT_PUBLIC_API_URL}${url}`)
    return response.json()
  },
  post: async (url: string, data: any) => {
    const response = await fetch(`${NEXT_PUBLIC_API_URL}${url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
    return response.json()
  },
}
