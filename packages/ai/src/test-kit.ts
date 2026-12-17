// A brand kit's summary for the tests of the AI functions that read it: a full brand core with `productLines`, and
// two looks, the second more used in paid ads. Imported by tests only.
import type { KitSummary } from '@dazbee/schema'

/** A look of the summary named `name`, with `adShare` of the brand's paid ads. */
export function testLook(name: string, adShare: number): KitSummary['looks'][number] {
  return {
    name,
    whereUsed: 'mostly ads',
    adShare,
    card: {
      look: `${name}: one pack on a flat colour.`,
      used_for: 'Launches',
      colour_recipe: { most_common: 'One flat colour a pack.' },
      colour_sets: [
        { backdrop: '#F2C94C', second_tone: '#E0B43A', headline: '#1B1B1B', body_text: '#1B1B1B', accent: '#FFFFFF' },
      ],
      lettering: [
        {
          role: 'headline',
          looks: 'bold condensed sans, upper case',
          colour: 'black',
          size: '8% of the height',
          length: 'three words',
          closest_google_font: 'Barlow Condensed',
        },
      ],
      devices: [{ name: 'Owl mascot', looks: 'A flat owl in a corner' }],
      imagery: 'Studio packs',
      copy: { headline: 'Short and dry', other_texts: '', call_to_action: 'Shop now' },
      logo: 'At the foot',
      keep: ['Show the pack'],
      avoid: ['Stock photos'],
    },
    layouts: [{ name: 'Pack hero', for_what: 'A launch.', layout: 'Headline on top, pack below.' }],
  }
}

/** A kit summary with a full core selling `productLines`, and two looks, the second more used in paid ads. */
export function testKit(productLines: readonly string[] = ['Cold brew packs']): KitSummary {
  return {
    core: {
      one_line: 'Small-batch cold brew coffee cans',
      audience: 'Busy creative professionals',
      positioning: 'Smooth low-acid energy without cafe queues',
      product_lines: productLines.map((name) => ({ name, kind: 'physical' })),
      offers_seen: ['20% off first box'],
      voice: {
        traits: ['warm', 'crisp'],
        how_it_writes: 'Short lines.',
        uses: ['brew'],
        never: ['synergy'],
        own_lines: ['Wake up slow'],
      },
      ad_voice: 'Punchy.',
      logo: 'A round owl',
      brand_colours: [{ hex: '#F2C94C', name: 'Owl yellow' }],
    },
    looks: [testLook('Text cards', 0.2), testLook('Pack studio', 0.8)],
  }
}
