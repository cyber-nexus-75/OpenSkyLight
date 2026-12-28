import { describe, expect, it } from 'vitest'
import { extractOgImage, extractRecipeJsonLd } from '../../src/main/services/recipeService'

describe('extractOgImage', () => {
  it('finds og:image in either attribute order', () => {
    expect(extractOgImage('<meta property="og:image" content="https://img.example/p.jpg">')).toBe(
      'https://img.example/p.jpg'
    )
    expect(extractOgImage('<meta content="https://img.example/p.jpg" property="og:image">')).toBe(
      'https://img.example/p.jpg'
    )
  })

  it('returns null when the page has no og:image', () => {
    expect(extractOgImage('<html><head><title>x</title></head></html>')).toBeNull()
  })
})

describe('extractRecipeJsonLd image', () => {
  const page = (image: unknown): string =>
    `<script type="application/ld+json">${JSON.stringify({
      '@type': 'Recipe',
      name: 'Pie',
      recipeIngredient: ['200 g flour'],
      image
    })}</script>`

  it('reads a string image', () => {
    expect(extractRecipeJsonLd(page('https://img.example/pie.jpg'))?.image).toBe('https://img.example/pie.jpg')
  })

  it('reads an image object and an array', () => {
    expect(extractRecipeJsonLd(page({ url: 'https://img.example/pie.jpg' }))?.image).toBe('https://img.example/pie.jpg')
    expect(extractRecipeJsonLd(page(['https://img.example/a.jpg', 'https://img.example/b.jpg']))?.image).toBe(
      'https://img.example/a.jpg'
    )
  })

  it('is null when the recipe has no image', () => {
    expect(extractRecipeJsonLd(page(undefined))?.image).toBeNull()
  })
})
