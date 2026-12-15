// The shop read's answer turned into items: Shopify variants and Firecrawl-read shop pages, and the shop pages a
// call names.
import { describe, expect, it } from 'vitest'

import type { CallOutput } from '@dazbee/schema'

import type { ShopAnswer, ShopifyProduct } from '../sellers/firecrawl.ts'
import { SHOP_ITEMS, SHOP_PRODUCTS, shopCall, shopItemsOf } from './shop.ts'

/** A Shopify product with `variants`, its photos given or one of its own. */
function product(
  id: number,
  title: string,
  variants: Partial<ShopifyProduct['variants'][number]>[],
  images: ShopifyProduct['images'] = [{ src: `https://cdn.example/${id}.jpg`, variant_ids: [] }],
): ShopifyProduct {
  return {
    id,
    title,
    handle: `product-${id}`,
    body_html: '<p>Cold brew,&nbsp;<strong>steeped</strong> for 12 hours.</p>',
    images,
    variants: variants.map((variant, index) => ({
      id: id * 100 + index,
      title: 'Default Title',
      price: '499.00',
      available: true,
      featured_image: null,
      ...variant,
    })),
  }
}

/** A Shopify shop read's output. */
function shopify(products: ShopifyProduct[], currency: string | null = 'INR'): CallOutput {
  const json: ShopAnswer = { source: 'shopify', url: 'https://shop.example', currency, products }
  return { kind: 'text', text: '', json }
}

describe('shopCall', () => {
  it('names the site’s own shop pages, a page of everything first, then the shortest', () => {
    const links = [
      'https://brand.example/about',
      'https://brand.example/collections/cold-brew',
      'https://elsewhere.example/shop',
      '/shop',
      'https://shop.brand.example/categories/all#top',
      'mailto:hello@brand.example',
    ]
    expect(shopCall('https://www.brand.example/', links)).toEqual({
      kind: 'scrape',
      target: 'https://www.brand.example/',
      pages: ['https://shop.brand.example/categories/all', 'https://www.brand.example/shop'],
    })
  })
})

describe('shopItemsOf', () => {
  it('gives each size and flavour you can buy its own row, with its own price and photo, or the product’s', () => {
    const items = shopItemsOf(
      shopify([
        product(
          1,
          'Face Serum',
          [
            { title: '30 ml', price: '284.00', featured_image: { src: 'https://cdn.example/30.jpg' } },
            { title: '50 ml', price: '379.50' },
            { title: '100 ml', price: '599.00', available: false },
          ],
          [
            { src: 'https://cdn.example/serum.jpg', variant_ids: [] },
            { src: 'https://cdn.example/50.jpg', variant_ids: [101] },
          ],
        ),
        product(2, 'Cold Brew <mark>Hazelnut</mark>', [{ price: '1199' }]),
        product(3, 'Flavours', [{ title: 'Hazelnut' }, { title: 'Vanilla' }], []),
      ]),
    )
    expect(items.map(({ product, option, price, photo }) => [product, option, price, photo])).toEqual([
      ['Face Serum', '30 ml', '₹284', 'https://cdn.example/30.jpg'],
      ['Face Serum', '50 ml', '₹379.50', 'https://cdn.example/50.jpg'],
      ['Cold Brew Hazelnut', '', '₹1,199', 'https://cdn.example/2.jpg'],
      ['Flavours', 'Hazelnut', '₹499', null],
      ['Flavours', 'Vanilla', '₹499', null],
    ])
    expect(items[0]).toMatchObject({
      key: '100',
      link: 'https://shop.example/products/product-1?variant=100',
      description: 'Cold brew, steeped for 12 hours.',
    })
  })

  it('writes each price in the shop’s currency, or the amount alone when the shop doesn’t say', () => {
    const price = (currency: string | null, amount: string) =>
      shopItemsOf(shopify([product(1, 'Mug', [{ price: amount }])], currency))[0]?.price
    expect([price('USD', '19.99'), price('EUR', '20.00'), price(null, '1250.00'), price('INR', 'free')]).toEqual([
      '$19.99',
      '€20',
      '1,250',
      '',
    ])
    expect([price('INR', '₹399'), price('EUR', '19,99'), price('EUR', '1.234,50')]).toEqual([
      '₹399',
      '€19.99',
      '€1,234.50',
    ])
  })

  it('reads the first 50 products in the shop’s order, and gives at most 150 rows', () => {
    const many = Array.from({ length: SHOP_PRODUCTS + 5 }, (_, n) => product(n + 1, `Product ${n + 1}`, [{}]))
    const read = shopItemsOf(shopify(many))
    expect(read).toHaveLength(SHOP_PRODUCTS)
    expect(read.at(-1)?.product).toBe(`Product ${SHOP_PRODUCTS}`)
    const sizes = Array.from({ length: 4 }, (_, size) => ({ title: `Size ${size + 1}` }))
    const wide = Array.from({ length: SHOP_PRODUCTS }, (_, n) => product(n + 1, `Product ${n + 1}`, sizes))
    const capped = shopItemsOf(shopify(wide))
    expect(capped).toHaveLength(SHOP_ITEMS)
    expect(capped.at(-1)).toMatchObject({ product: 'Product 38', option: 'Size 2' })
  })

  it('gives a Firecrawl-read page’s items in the same columns, leaving sold-out ones out', () => {
    const json: ShopAnswer = {
      source: 'pages',
      pages: [
        {
          url: 'https://brand.example/shop',
          json: {
            products: [
              {
                product: 'Peanut Butter',
                option: '340 g',
                price: 399,
                currency: 'INR',
                photo: '/pb.webp',
                link: '/p/pb',
              },
              { product: 'Peanut Butter', option: '1 kg', price: '899', currency: 'INR', sold_out: true },
              { product: 'Protein Bar', price: 2.5, currency: 'usd', description: 'Twelve <b>bars</b>' },
              { option: 'nameless' },
            ],
          },
        },
      ],
    }
    expect(shopItemsOf({ kind: 'text', text: '', json })).toEqual([
      {
        key: 'https://brand.example/p/pb|340 g',
        product: 'Peanut Butter',
        option: '340 g',
        price: '₹399',
        photo: 'https://brand.example/pb.webp',
        link: 'https://brand.example/p/pb',
        description: '',
      },
      {
        key: 'protein bar|',
        product: 'Protein Bar',
        option: '',
        price: '$2.50',
        photo: null,
        link: null,
        description: 'Twelve bars',
      },
    ])
  })

  it('gives nothing for a site with no shop, or an answer that is no shop read’s', () => {
    expect(shopItemsOf({ kind: 'text', text: '', json: { source: 'none' } })).toEqual([])
    expect(shopItemsOf({ kind: 'text', text: 'no json' })).toEqual([])
  })
})
