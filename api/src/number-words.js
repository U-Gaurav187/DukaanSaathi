// Conservative number-word support for explicit rupee amounts and product quantities in the six launch languages.
// This is not a general-purpose speech parser; the LLM still identifies the transaction and entities.

const NUMBER_WORDS = new Map();
const add = (words, value) => words.forEach(word => NUMBER_WORDS.set(word.normalize('NFKC').toLocaleLowerCase('und'), value));

// English (including common Indian-English phrasing)
add(['zero'], 0); add(['one','a'], 1); add(['two'], 2); add(['three'], 3); add(['four'], 4); add(['five'], 5);
add(['six'], 6); add(['seven'], 7); add(['eight'], 8); add(['nine'], 9); add(['ten'], 10);
add(['eleven'], 11); add(['twelve'], 12); add(['thirteen'], 13); add(['fourteen'], 14); add(['fifteen'], 15);
add(['sixteen'], 16); add(['seventeen'], 17); add(['eighteen'], 18); add(['nineteen'], 19);
add(['twenty'], 20); add(['thirty'], 30); add(['forty'], 40); add(['fifty'], 50); add(['sixty'], 60);
add(['seventy'], 70); add(['eighty'], 80); add(['ninety'], 90);
add(['hundred'], 100); add(['thousand'], 1000); add(['lakh','lac'], 100000);
add(['and','और','आणि','আর','மற்றும்','અને'], -1);
// Common Hindi/Hinglish transliterations produced by speech recognisers.
add(['shunya','shoonya'], 0); add(['ek'], 1); add(['do'], 2); add(['teen'], 3); add(['char','chaar'], 4);
add(['paanch','panch'], 5); add(['chhe','chhah'], 6); add(['saat'], 7); add(['aath'], 8); add(['nau'], 9); add(['das'], 10);
add(['gyarah','gyaarah'], 11); add(['barah'], 12); add(['terah'], 13); add(['chaudah'], 14); add(['pandrah'], 15);
add(['solah'], 16); add(['satrah'], 17); add(['atharah'], 18); add(['unnees'], 19); add(['bees'], 20);
add(['tees'], 30); add(['chalees'], 40); add(['pachaas'], 50); add(['saath'], 60); add(['sattar'], 70);
add(['assi'], 80); add(['nabbe'], 90); add(['sau'], 100); add(['hazaar','hazar'], 1000); add(['laakh'], 100000);

// Hindi
add(['शून्य'], 0); add(['एक'], 1); add(['दो'], 2); add(['तीन'], 3); add(['चार'], 4); add(['पांच','पाँच'], 5);
add(['छह','छः'], 6); add(['सात'], 7); add(['आठ'], 8); add(['नौ'], 9); add(['दस'], 10); add(['ग्यारह'], 11);
add(['बारह'], 12); add(['तेरह'], 13); add(['चौदह'], 14); add(['पंद्रह','पन्द्रह'], 15); add(['सोलह'], 16);
add(['सत्रह'], 17); add(['अठारह'], 18); add(['उन्नीस'], 19); add(['बीस'], 20); add(['तीस'], 30); add(['चालीस'], 40);
add(['पचास'], 50); add(['साठ'], 60); add(['सत्तर'], 70); add(['अस्सी'], 80); add(['नब्बे'], 90);
add(['सौ'], 100); add(['हजार'], 1000); add(['लाख'], 100000);

// Marathi
add(['शून्य'], 0); add(['एक'], 1); add(['दोन'], 2); add(['तीन'], 3); add(['चार'], 4); add(['पाच'], 5); add(['सहा'], 6);
add(['सात'], 7); add(['आठ'], 8); add(['नऊ'], 9); add(['दहा'], 10); add(['अकरा'], 11); add(['बारा'], 12);
add(['तेरा'], 13); add(['चौदा'], 14); add(['पंधरा'], 15); add(['सोळा'], 16); add(['सतरा'], 17); add(['अठरा'], 18);
add(['एकोणीस'], 19); add(['वीस'], 20); add(['तीस'], 30); add(['चाळीस'], 40); add(['पन्नास'], 50); add(['साठ'], 60);
add(['सत्तर'], 70); add(['ऐंशी'], 80); add(['नव्वद'], 90); add(['शंभर'], 100); add(['हजार'], 1000); add(['लाख'], 100000);
add(['पाचशे'], 500); add(['दोनशे'], 200); add(['तीनशे'], 300); add(['चारशे'], 400);

// Bengali
add(['শূন্য'], 0); add(['এক'], 1); add(['দুই','দু'], 2); add(['তিন'], 3); add(['চার'], 4); add(['পাঁচ'], 5); add(['ছয়','ছয়'], 6);
add(['সাত'], 7); add(['আট'], 8); add(['নয়','নয়'], 9); add(['দশ'], 10); add(['এগারো'], 11); add(['বারো'], 12);
add(['তেরো'], 13); add(['চৌদ্দ'], 14); add(['পনেরো'], 15); add(['ষোলো'], 16); add(['সতেরো'], 17); add(['আঠারো'], 18);
add(['উনিশ'], 19); add(['কুড়ি','কুড়ি'], 20); add(['ত্রিশ'], 30); add(['চল্লিশ'], 40); add(['পঞ্চাশ'], 50);
add(['ষাট'], 60); add(['সত্তর'], 70); add(['আশি'], 80); add(['নব্বই'], 90); add(['একশো','একশ'], 100);
add(['হাজার'], 1000); add(['লাখ'], 100000); add(['পাঁচশো','পাঁচশ'], 500); add(['তিনশো','তিনশ'], 300);
add(['বারোশো','বারোশ'], 1200); add(['দুইশো','দুইশ'], 200); add(['চারশো','চারশ'], 400);

// Tamil
add(['பூஜ்ஜியம்','சுழியம்'], 0); add(['ஒன்று','ஒரு'], 1); add(['இரண்டு'], 2); add(['மூன்று'], 3); add(['நான்கு'], 4);
add(['ஐந்து'], 5); add(['ஆறு'], 6); add(['ஏழு'], 7); add(['எட்டு'], 8); add(['ஒன்பது'], 9); add(['பத்து'], 10);
add(['பதினொன்று'], 11); add(['பன்னிரண்டு'], 12); add(['பதிமூன்று'], 13); add(['பதினான்கு'], 14); add(['பதினைந்து'], 15);
add(['பதினாறு'], 16); add(['பதினேழு'], 17); add(['பதினெட்டு'], 18); add(['பத்தொன்பது'], 19); add(['இருபது'], 20);
add(['முப்பது'], 30); add(['நாற்பது'], 40); add(['ஐம்பது'], 50); add(['அறுபது'], 60); add(['எழுபது'], 70);
add(['எண்பது'], 80); add(['தொண்ணூறு'], 90); add(['நூறு','நூற்று'], 100); add(['ஆயிரம்','ஆயிரத்து'], 1000); add(['லட்சம்','லட்ச'], 100000);
add(['இருநூறு'], 200); add(['முன்னூறு'], 300); add(['நானூறு'], 400); add(['ஐநூறு'], 500);
add(['அறுநூறு'], 600); add(['எழுநூறு'], 700); add(['எண்ணூறு'], 800); add(['தொள்ளாயிரம்'], 900);

// Gujarati
add(['શૂન્ય'], 0); add(['એક'], 1); add(['બે'], 2); add(['ત્રણ'], 3); add(['ચાર'], 4); add(['પાંચ'], 5); add(['છ'], 6);
add(['સાત'], 7); add(['આઠ'], 8); add(['નવ'], 9); add(['દસ'], 10); add(['અગિયાર'], 11); add(['બાર'], 12);
add(['તેર'], 13); add(['ચૌદ'], 14); add(['પંદર'], 15); add(['સોળ'], 16); add(['સત્તર'], 17); add(['અઢાર'], 18);
add(['ઓગણીસ'], 19); add(['વીસ'], 20); add(['ત્રીસ'], 30); add(['ચાલીસ'], 40); add(['પચાસ'], 50); add(['સાઠ'], 60);
add(['સિત્તેર'], 70); add(['એંસી'], 80); add(['નેવું'], 90); add(['સો'], 100); add(['હજાર'], 1000); add(['લાખ'], 100000);
add(['બેસો'], 200); add(['ત્રણસો'], 300); add(['ચારસો'], 400); add(['પાંચસો'], 500); add(['છસો'], 600);
add(['બારસો'], 1200); add(['તેરસો'], 1300);

const CURRENCY_WORDS = new Set([
  'rupee','rupees','rs','inr','रुपया','रुपये','रुपए','रुपयों','रुपय','रुपयां','रुपयांची','रुपयांचे','रुपयाचा','रुपयात','rupaye','rupya','rupiya','rupiye','rupey','rupay','rupaaye','rupees',
  'টাকা','টাকায়','টাকার','রুপি','রুপী','taka',
  'ரூபாய்','ரூபா','ரூபாய்க்கு','roobai','rubai',
  'રૂપિયા','રૂપિયો','રૂપિયાની','રૂપિયે'
]);

function cleanToken(value) {
  return value.normalize('NFKC').toLocaleLowerCase('und').replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '');
}

function parseNumberPhrase(words) {
  const meaningfulWords = words.filter(word => NUMBER_WORDS.get(word) !== -1);
  if (!meaningfulWords.length || meaningfulWords.some(word => !NUMBER_WORDS.has(word))) return null;
  let total = 0;
  let group = 0;
  for (const word of meaningfulWords) {
    const value = NUMBER_WORDS.get(word);
    if (value === 100) {
      group = (group || 1) * 100;
    } else if (value === 1000 || value === 100000) {
      total += (group || 1) * value;
      group = 0;
    } else {
      group += value;
    }
  }
  const result = total + group;
  return Number.isSafeInteger(result) && result > 0 ? result : null;
}

export function extractNumberWordAmounts(transcript) {
  const tokens = String(transcript ?? '').normalize('NFKC').toLocaleLowerCase('und').split(/\s+/u).map(cleanToken).filter(Boolean);
  const amounts = [];
  for (let index = 0; index < tokens.length; index += 1) {
    if (!CURRENCY_WORDS.has(tokens[index])) continue;
    const maxLength = Math.min(6, index);
    for (let length = maxLength; length >= 1; length -= 1) {
      const value = parseNumberPhrase(tokens.slice(index - length, index));
      if (value !== null) {
        amounts.push(value);
        break;
      }
    }
  }
  return [...new Set(amounts)];
}


// Number phrases without a currency suffix, used for stock and item quantities.
// This returns candidates only; callers still bind them to a specific quantity field.
export function extractNumberWordSequences(transcript) {
  const tokens = String(transcript ?? '').normalize('NFKC').toLocaleLowerCase('und').split(/\s+/u).map(cleanToken).filter(Boolean);
  const values = [];
  for (let end = 1; end <= tokens.length; end += 1) {
    const maxLength = Math.min(6, end);
    for (let length = maxLength; length >= 1; length -= 1) {
      const value = parseNumberPhrase(tokens.slice(end - length, end));
      if (value !== null) {
        values.push(value);
        break;
      }
    }
  }
  return [...new Set(values)];
}
