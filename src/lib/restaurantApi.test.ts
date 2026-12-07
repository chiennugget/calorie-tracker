import { describe, expect, it } from 'vitest'
import { menuItemName, menuItemSummary, parseFatSecretFood, parseRestaurantRow, type RestaurantRow } from './restaurantApi'

const row = (over: Partial<RestaurantRow> = {}): RestaurantRow => ({
  item_id: 'kfc__zinger',
  restaurant_name: 'KFC',
  item_name: 'Zinger',
  variant: null,
  basis: 'per_serving',
  serving_size_g: 202,
  serving_size_ml: null,
  calories_kcal: 509,
  protein_g: 30.4,
  carbs_g: 41.26,
  fat_g: 24,
  confidence: 'Official',
  region: 'SG',
  notes: null,
  source_name: 'KFC Singapore nutrition table',
  source_url: 'https://www.kfc.com.sg',
  ...over,
})

describe('parseRestaurantRow', () => {
  it('maps a per-serving official row', () => {
    const i = parseRestaurantRow(row())!
    expect(i).toMatchObject({
      key: 'r:kfc__zinger',
      provider: 'restaurant',
      basis: 'per_serving',
      nutrients: { calories: 509, protein: 30.4, carbs: 41.3, fat: 24 },
      confidence: 'Official',
      region: 'SG',
      macrosIncomplete: false,
    })
    expect(menuItemName(i)).toBe('KFC Zinger')
    expect(menuItemSummary(i)).toBe('509 kcal')
  })

  it('keeps per-100 ml rows with their cup size, and flags missing macros', () => {
    const i = parseRestaurantRow(row({ basis: 'per_100ml', serving_size_ml: 354, protein_g: null, variant: 'Tall' }))!
    expect(i.basis).toBe('per_100ml')
    expect(i.servingAmount).toBe(354)
    expect(i.nutrients.protein).toBe(0)
    expect(i.macrosIncomplete).toBe(true)
    expect(menuItemSummary(i)).toBe('509 kcal / 100 ml')
  })

  it('drops rows without calories', () => {
    expect(parseRestaurantRow(row({ calories_kcal: null }))).toBeNull()
  })

  it('does not repeat the brand in the logged name', () => {
    expect(menuItemName(parseRestaurantRow(row({ restaurant_name: 'KFC', item_name: 'KFC Original Recipe' }))!)).toBe(
      'KFC Original Recipe',
    )
  })
})

describe('parseFatSecretFood', () => {
  const food = {
    id: '1',
    name: 'Chicken Sandwich',
    brand: 'Shake Shack',
    url: 'https://foods.fatsecret.com/x',
    serving: '1 sandwich',
    serving_g: null,
    calories_kcal: 550,
    protein_g: 33,
    carbs_g: 46,
    fat_g: 25,
  }

  it('marks results as Estimated per serving', () => {
    const i = parseFatSecretFood(food)!
    expect(i).toMatchObject({ provider: 'fatsecret', basis: 'per_serving', confidence: 'Estimated', variant: '1 sandwich' })
    expect(menuItemName(i)).toBe('Shake Shack Chicken Sandwich')
  })

  it('treats "100g" / "100ml" servings as per-100 values', () => {
    expect(parseFatSecretFood({ ...food, serving: '100g' })).toMatchObject({ basis: 'per_100g', servingAmount: 100 })
    expect(parseFatSecretFood({ ...food, serving: '100 ml' })).toMatchObject({ basis: 'per_100ml' })
  })

  it('drops foods without calories', () => {
    expect(parseFatSecretFood({ ...food, calories_kcal: null })).toBeNull()
  })
})
