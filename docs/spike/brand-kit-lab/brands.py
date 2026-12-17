BRANDS = [
    {"slug": "wholetruth", "name": "The Whole Truth", "url": "https://thewholetruthfoods.com", "ig": "thewholetruthfoods", "page": "108531977179455"},
    {"slug": "sleepyowl", "name": "Sleepy Owl", "url": "https://sleepyowl.co", "ig": "sleepyowlcoffee", "page": "631432006996993"},
    {"slug": "minimalist", "name": "Minimalist", "url": "https://beminimalist.co", "ig": "beminimalist__", "page": "107597820995682"},
    {"slug": "bombayshaving", "name": "Bombay Shaving Company", "url": "https://www.bombayshavingcompany.com", "ig": "bombayshavingcompany", "page": "1737772143174400"},
    {"slug": "rocketlane", "name": "Rocketlane", "url": "https://www.rocketlane.com", "ig": "rocketlanehq", "page": "100773121957190", "linkedin": "Rocketlane"},
    {"slug": "optus", "name": "Optus", "url": "https://www.optus.com.au", "ig": "optus", "page": "86398004596"},
    {"slug": "mokobara", "name": "Mokobara", "url": "https://mokobara.com", "ig": "mokobara", "page": None, "query": "Mokobara"},
    {"slug": "zerodha", "name": "Zerodha", "url": "https://zerodha.com", "ig": "zerodhaonline", "page": None, "query": "Zerodha"},
]

BY_SLUG = {b["slug"]: b for b in BRANDS}

# One brief per brand, used by every version. `product`: a real product photo attached to the round, when there is one.
BRIEFS = {
    "wholetruth": {"words": "Snackbar Hazelnut Fudge: the afternoon snack at your desk, with nothing to hide. Square feed ad.", "product": "product0.jpg",
                   "product_facts": ["Product: The Whole Truth Snackbar, Hazelnut Fudge", "Made of hazelnuts, dates, milk and cocoa. That's all."]},
    "sleepyowl": {"words": "Cold brew packs: make cafe-style cold coffee at home in minutes. Square feed ad.", "product": "product.jpg"},
    "minimalist": {"words": "Our 10% Niacinamide serum for oily, acne-prone skin. Square feed ad.", "product": "product.jpg"},
    "bombayshaving": {"words": "Shaving kit as a New Year gift for him. Square feed ad.", "product": "product.jpg"},
    "rocketlane": {"words": "Get heads of customer onboarding at SaaS companies to book a demo of Rocketlane. Square feed ad.", "product": None},
    "optus": {"words": "Optus 5G Home Internet for people who rent and move often. Square feed ad.", "product": None},
    "mokobara": {"words": "Our cabin suitcase for weekend trips. Square feed ad.", "product": None},
    "zerodha": {"words": "Open a Zerodha account and start investing in mutual funds with zero commission. Square feed ad.", "product": None},
}
