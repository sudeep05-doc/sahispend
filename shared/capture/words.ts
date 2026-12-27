// Ordinary words and well-known names, by starter category. Whole words only.
const WORDS: Record<string, string> = {
  groceries: 'grocery groceries vegetable vegetables veggies sabzi sabji fruit fruits banana mango apple onion potato tomato milk doodh curd dahi paneer egg eggs anda bread butter rice atta flour dal oil kirana ration supermarket dmart bigbasket blinkit zepto instamart grofers jiomart reliance fresh spencers ratnadeep nandini amul provision provisions meat fish chicken mutton',
  food: 'chai tea coffee kaapi samosa lunch dinner breakfast snack snacks meal meals biryani dosa idli vada paratha thali pizza burger momos juice lassi icecream cake sweets mithai restaurant cafe dhaba hotel canteen tiffin bakery swiggy zomato eatclub eatsure dominos mcdonald mcdonalds kfc starbucks chaayos haldiram haldirams barista subway bar bistro kitchen foods darshini chaat maggi nashta khana eazydiner barbeque nation chaipoint',
  transport: 'auto rickshaw rick cab taxi uber ola rapido bus metro train local petrol diesel fuel parking toll fastag bmtc dtc best namma ride scooter bike cng ev charging hpcl bpcl iocl shell petroleum indianoil',
  home: 'rent maid cook deposit furniture ikea plumber electrician carpenter repair society maintenance cleaning gas cylinder lpg indane mattress curtains hostel pg',
  bills: 'bill bills recharge electricity current bijli water wifi broadband internet mobile phone postpaid prepaid airtel jio vi vodafone bsnl act tatasky dth bescom tneb tnpdcl msedcl torrent insurance premium lic emi tax fee fees',
  shopping: 'amazon flipkart myntra meesho ajio nykaa shirt tshirt jeans shoes dress saree kurta clothes headphones earphones charger cable phone laptop bag watch croma decathlon lifestyle westside zara hm shoppers mall',
  health: 'medicine medicines tablets doctor hospital clinic pharmacy chemist medical apollo pharmeasy netmeds 1mg medplus dentist lab test blood gym physio dawai',
  fun: 'movie movies film cinema pvr inox bookmyshow netflix hotstar prime spotify youtube game games concert party beer pub arcade steam playstation',
  learning: 'book books course courses class classes tuition udemy coursera exam stationery notebook pen pens print printout photocopy xerox college school library',
  family: 'gift gifts mom mum dad papa mummy amma appa sister brother wedding birthday donation temple charity diwali rakhi',
  other: 'haircut salon parlour laundry dryclean courier stamp',
  travel: 'flight flights hotelroom irctc makemytrip goibibo yatra redbus airbnb oyo indigo airindia vistara akasa trip trek visa luggage cleartrip ixigo',
};
const LOOKUP = new Map(Object.entries(WORDS).flatMap(([id, words]) => words.split(' ').map((w) => [w, id] as const)));
/** The starter category an ordinary word or well-known name belongs to */
export const wordCategory = (w: string) => LOOKUP.get(w) ?? (w.length > 3 && w.endsWith('s') ? LOOKUP.get(w.slice(0, -1)) : undefined);
/** Starter words by first letter, for spotting a slip of the finger. Short words are too alike to try. */
const LONG = Map.groupBy([...LOOKUP.keys()].filter((w) => w.length > 5), (w) => w[0]!);
export const longWords = (first: string) => LONG.get(first) ?? [];
export const knownWord = (text: string) => plain(text).split(' ').some((w) => wordCategory(w));
const HINDI: [RegExp, string][] = [[/चाय|कॉफी|खाना|नाश्ता|समोसा/, 'food'], [/दूध|सब्जी|सब्ज़ी|फल|राशन/, 'groceries'], [/ऑटो|बस|रिक्शा|पेट्रोल/, 'transport'], [/किराया/, 'home'], [/बिजली|रिचार्ज/, 'bills'], [/दवा|दवाई/, 'health']];
export const hindiCategory = (text: string) => HINDI.find(([r]) => r.test(text))?.[1];

/** Lower case, letters and digits only, single spaces */
export const plain = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
