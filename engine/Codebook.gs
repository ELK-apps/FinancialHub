/**
 * Merchant codebook. Each category lists keywords found in merchant names.
 * Matching ignores case/punctuation and the LONGEST matching keyword wins,
 * so "grabfood" (Food) beats "grab" (Transport) and "ntuc income" (Bills) beats "ntuc" (Groceries).
 * Keywords of 4 letters or fewer must match a whole word. Add your own any time.
 */
const CODEBOOK = {
  'Food & Dining': [
    'qlub', 'cai fan', 'qashier', 'economic rice', 'chuang yi',
    // fast food & chains
    'mcdonald', 'kfc', 'burger king', 'subway', 'jollibee', 'popeyes', 'mos burger', "carl's jr", 'shake shack', 'fatburger',
    'wendy', 'texas chicken', 'long john silver', 'pizza hut', 'domino', 'canadian pizza', 'pastamania', 'saizeriya',
    'astons', 'ayam penyet', 'ayam', 'a&w', 'old chang kee', 'mr bean', 'soya', 'yong tau foo', 'ya kun', 'toast box',
    'killiney', 'kopitiam', 'koufu', 'food republic', 'food junction', 'foodfare', 'rasapura', 'bakery', 'bread talk',
    'breadtalk', 'paris baguette', 'four leaves', 'delifrance', 'cedele', 'tiong bahru bakery', 'bengawan solo', 'bacha coffee',
    'starbucks', 'coffee bean', 'arabica', 'costa coffee', 'tim hortons', 'kopi', 'fun toast', 'the kopi',
    // bubble tea & drinks
    'gong cha', 'liho', 'koi the', 'koi cafe', 'each a cup', 'playmade', 'chicha san chen', 'tiger sugar', 'heytea', 'hey tea',
    'chagee', 'luckin', 'tealive', 'bubble tea', 'boba', 'juice', 'fruit tea', 'milk tea', 'mixue', 'r&b tea',
    // restaurants
    'din tai fung', 'paradise', 'crystal jade', 'putien', 'imperial treasure', 'tim ho wan', 'swee choon', 'jumbo seafood',
    'song fa', 'hawker chan', 'liao fan', 'haidilao', 'hai di lao', 'wok hey', 'sushi express', 'genki', 'sushiro', 'ichiban',
    'yoshinoya', 'ootoya', 'ajisen', 'ippudo', 'marutama', 'tonkotsu', 'kimbap', 'bonchon', 'seoul garden', 'sambal', 'zam zam',
    'nando', 'fish & co', 'swensen', 'ponderosa', 'tony roma', 'outback', 'hard rock cafe', 'wild honey', 'summer pavilion',
    'ding tai', 'dian xiao er', 'tai er', 'xiang xiang', 'lau pa sat', 'maxwell', 'newton food', 'chomp chomp', 'geylang',
    // delivery / dining platforms
    'foodpanda', 'deliveroo', 'grabfood', 'grab food', 'shopeefood', 'shopee food', 'oddle', 'burpple', 'chope', 'eatigo',
    'tablecheck', 'capitaland dine', 'dine in', 'beyond the vines', 'foodline', 'fooddelivery',
    // generic words
    'restaurant', 'cafe', 'caffe', 'coffee', 'bistro', 'kitchen', 'bbq', 'grill', 'eatery', 'canteen', 'food court', 'foodcourt',
    'hawker', 'catering', 'dessert', 'gelato', 'ice cream', 'pasta', 'pizza', 'sushi', 'ramen', 'noodle', 'prata', 'laksa',
    'hotpot', 'steamboat', 'dim sum', 'bak kut teh', 'satay', 'mala', 'nasi', 'curry', 'seafood', 'dumpling', 'bar & grill',
    'brewery', 'taproom', 'wine bar', 'tavern', 'gastro', 'diner', 'roti', 'kebab', 'teppanyaki', 'izakaya', 'yakiniku',
    'burger', 'chicken rice', 'wanton', 'porridge', 'congee', 'popiah', 'rojak', 'char kway', 'fishball', 'minced meat'
  ],

  'Groceries': [
    'ntuc fairprice', 'fairprice', 'fair price', 'ntuc fp', 'fp xtra', 'fpxtra', 'ntuc finest', 'cold storage', 'sheng siong', 'giant',
    'don don donki', 'donki', 'redmart', 'mustafa', 'meidi-ya', 'meidiya', 'marketplace', 'market place', "jasons", 'little farms',
    'huber', "ryan's grocery", 'fresh fruit', 'fruit', 'vegetable', 'butcher', '7-eleven', '7 eleven', 'cheers', 'dairy farm',
    'supermarket', 'hypermarket', 'minimart', 'mini mart', 'provision', 'wet market', 'happyfresh', 'happy fresh', 'amazon fresh',
    'frozen', 'seafood market', 'fish monger', 'sinsin', 'bee cheng hiang', 'bengawan', 'tesco', 'mydin', 'aeon big', 'lotus',
    'prime supermarket', 'hao mart', 'jaya grocer', 'village grocer', 'ntuc'
  ],

  'Transport': [
    'grab', 'grabtaxi', 'grab ride', 'gojek', 'tada', 'ryde', 'comfortdelgro', 'comfort delgro', 'cdg', 'cdg zig', 'trans-cab', 'trans cab',
    'premier taxi', 'strides', 'simplygo', 'simply go', 'sbs transit', 'smrt', 'ez-link', 'ezlink', 'ez link', 'transitlink', 'lta',
    'bluesg', 'blue sg', 'getgo', 'shariot', 'tribecar', 'carpark', 'car park', 'parking', 'parking.sg', 'erp', 'toll', 'shell',
    'esso', 'caltex', 'spc', 'sinopec', 'petrol', 'fuel', 'onemotoring', 'one motoring', 'motorist', 'tyre', 'autocare', 'car wash',
    'taxi', 'cab', 'bus', 'mrt', 'lrt', 'train', 'ferry', 'bike', 'scooter', 'beam', 'causeway link', 'cw1', 'transtar', 'aeroline'
  ],

  'Shopping': [
    'bridal', 'wedding', 'best-electri', 'best electri',
    'panduo', 'pinduoduo', 'weixin', 'wechat', 'tmall', 'jd.com', 'xianyu', '1688', 'alipay',
    'shopee', 'lazada', 'lazmall', 'amazon', 'taobao', 'qoo10', 'temu', 'shein', 'zalora', 'aliexpress', 'ebay', 'carousell', 'fave',
    'ikea', 'courts', 'harvey norman', 'challenger', 'best denki', 'gain city', 'uniqlo', 'zara', 'h&m', 'cotton on', 'muji', 'daiso',
    'miniso', 'typo', 'mango', 'massimo dutti', 'charles & keith', 'charles and keith', 'pedro', 'love bonito', 'in good company',
    'adidas', 'nike', 'decathlon', 'sports direct', 'running lab', 'puma', 'new balance', 'skechers', 'crocs', 'birkenstock',
    'kinokuniya', 'popular bookstore', 'popular book', 'times bookstore', 'mph', 'art friend', 'spotlight', 'apple store',
    'apple retail', 'samsung', 'toys r us', 'toys', 'lego', 'mothercare', 'baby kingdom', 'motherswork', 'pet lovers', 'pet lover',
    'pets', 'florist', 'flowers', 'tangs', 'isetan', 'robinsons', 'takashimaya', 'sephora', 'bookstore', 'boutique',
    'fashion', 'jewel', 'jewellery', 'goldheart', 'poh heng', 'lee hwa', 'pandora', 'swarovski', 'tiffany', 'cartier', 'gucci',
    'louis vuitton', 'prada', 'coach', 'michael kors', 'kate spade', 'mall', 'department store', 'iherb', 'optics',
    'gift', 'stationery', 'hardware', 'furniture', 'lighting', 'mattress', 'laundry', 'dry clean', 'tailor', 'camera', 'phone shop'
  ],

  'Bills & Utilities': [
    'singtel', 'starhub', 'm1', 'simba', 'circles.life', 'circles life', 'giga', 'myrepublic', 'whizcomms', 'viewqwest', 'sp services',
    'sp group', 'spgroup', 'pub', 'city energy', 'senoko', 'geneco', 'keppel electric', 'union power', 'tuas power', 'iras', 'cpf',
    'town council', 'hdb', 'condo', 'mcst', 'management corporation', 'property management', 'aia', 'prudential', 'great eastern',
    'ntuc income', 'income insurance', 'manulife', 'fwd', 'allianz', 'axa', 'china life', 'singlife', 'hsbc life', 'insurance',
    'assurance', 'giro', 'bill payment', 'utilities', 'electricity', 'broadband', 'telco', 'property tax', 'road tax', 'season parking',
    'sp mobile', 'mobile plan', 'gomo', 'redone', 'rent', 'rental', 'maintenance fee', 'conservancy'
  ],

  'Health': [
    'guardian', 'watsons', 'unity', 'raffles medical', 'parkway', 'mount elizabeth', 'gleneagles', 'mount alvernia', 'sgh', 'ttsh',
    'nuh', 'kkh', 'polyclinic', 'healthway', 'clinic', 'pharmacy', 'dental', 'dentist', 'physio', 'chiropractic', 'tcm', 'eu yan sang',
    'optical', 'optometrist', 'medical', 'hospital', 'doctor', 'vitamin', 'gnc', 'wellness', 'fitness first', 'anytime fitness',
    'activesg', 'active sg', 'gym', 'yoga', 'pilates', 'virgin active', 'f45', 'barry', 'crossfit', 'vet', 'veterinary', 'animal clinic',
    'health', 'medicine', 'diagnostic', 'screening', 'specialist', 'orthodontic', 'eye centre', 'swimming', 'sports hall'
  ],

  'Entertainment': [
    'golden village', 'gv', 'shaw', 'cathay cineplex', 'filmgarde', 'cinema', 'movie', 'sistic', 'ticketmaster', 'timezone',
    'bowling', 'karaoke', 'k box', 'teo heng', 'sentosa', 'universal studios', 'rws', 'resorts world', 'aquarium', 'zoo',
    'bird paradise', 'gardens by the bay', 'science centre', 'artscience', 'escape room', 'trampoline', 'arcade', 'playstation',
    'nintendo', 'xbox', 'steam', 'epic games', 'blizzard', 'riot games', 'google play', 'app store', 'mobile legends', 'concert',
    'theatre', 'museum', 'attraction', 'amusement', 'billiard', 'laser tag', 'go kart', 'paintball', 'nightclub'
  ],

  'Subscriptions': [
    'netflix', 'spotify', 'disney', 'youtube premium', 'youtube', 'apple.com/bill', 'apple music', 'apple tv', 'icloud', 'google one',
    'google storage', 'dropbox', 'chatgpt', 'openai', 'anthropic', 'claude.ai', 'microsoft', 'adobe', 'canva', 'notion', 'hbo',
    'viu', 'iqiyi', 'amazon prime', 'prime video', 'kindle', 'audible', 'tidal', 'straits times', 'business times', 'bloomberg',
    'linkedin', 'duolingo', 'headspace', 'strava', 'zoom', 'github', 'nordvpn', 'expressvpn', 'subscription', 'membership', 'patreon',
    'onlyfans', 'medium.com', 'substack', 'masterclass', 'grammarly', 'lastpass', '1password'
  ],

  'Education': [
    'school', 'tuition', 'enrichment', 'kumon', 'mindchamps', 'tutor', 'coursera', 'udemy', 'skillsfuture', 'university', 'nus', 'ntu',
    'smu', 'sim', 'polytechnic', 'kindergarten', 'childcare', 'preschool', 'my first skool', 'pcf', 'moe', 'learning', 'academy',
    'college', 'institute', 'education', 'lesson', 'workshop', 'course', 'seminar', 'training', 'exam', 'ielts', 'toefl'
  ],

  'Travel': [
    'singapore airlines', 'sia', 'scoot', 'flyscoot', 'jetstar', 'airasia', 'tigerair', 'cathay pacific', 'emirates', 'qantas',
    'airline', 'airways', 'airlines', 'agoda', 'booking.com', 'expedia', 'trip.com', 'ctrip', 'airbnb', 'klook', 'kkday', 'traveloka',
    'hotels.com', 'marriott', 'hilton', 'hyatt', 'accor', 'ibis', 'novotel', 'shangri-la', 'fullerton', 'mandarin oriental', 'hotel',
    'resort', 'hostel', 'changi', 'visa', 'immigration', 'travelex', 'forex', 'money changer', 'moneychanger', 'luggage', 'tour',
    'holiday', 'travel agency', 'cruise', 'royal caribbean', 'genting', 'dream cruise', 'star cruise'
  ],

  'Personal Care': [
    'salon', 'hair', 'barber', 'spa', 'massage', 'nail', 'lash', 'brow', 'beauty', 'facial', 'waxing', 'sasa', 'innisfree', 'mac cosmetics',
    'the body shop', 'bath & body', 'kiehl', 'laneige', 'shiseido', 'lush', 'toni & guy', 'toni guy', 'toni&guy', 'shunji matsuo',
    'hairdresser', 'aesthetic', 'skincare', 'cosmetic', 'perfume', 'fragrance', 'reflexology', 'foot massage', 'threading', 'tattoo'
  ],

  'Transfers': [
    'paynow', 'atm', 'cash withdrawal', 'cash advance', 'transfer', 'remittance', 'western union', 'wise', 'instarem', 'revolut',
    'paypal', 'top up', 'topup', 'nets', 'grabpay', 'paylah', 'genie', 'gpay', 'google pay', 'venmo', 'cash'
  ]
};
