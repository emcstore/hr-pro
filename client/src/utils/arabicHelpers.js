/**
 * Extract birth_date (YYYY-MM-DD) and gender ('male' | 'female') from a 14-digit Egyptian National ID.
 */
export function extractFromNationalId(nid) {
  const s = String(nid || '').trim();
  if (!/^[23]\d{13}$/.test(s)) return null;
  const century = s[0] === '2' ? 1900 : 2000;
  const year = century + Number(s.slice(1, 3));
  const month = Number(s.slice(3, 5));
  const day = Number(s.slice(5, 7));
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const birth_date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const genderDigit = Number(s[12]);
  const gender = genderDigit % 2 === 0 ? 'female' : 'male';
  return { birth_date, gender };
}

const NAME_DICTIONARY = {
  احمد: 'Ahmed',
  أحمد: 'Ahmed',
  محمد: 'Mohamed',
  محمود: 'Mahmoud',
  علي: 'Ali',
  على: 'Ali',
  حسن: 'Hassan',
  حسين: 'Hussein',
  ابراهيم: 'Ibrahim',
  إبراهيم: 'Ibrahim',
  عمر: 'Omar',
  عمرو: 'Amr',
  خالد: 'Khaled',
  يوسف: 'Youssef',
  مصطفى: 'Mostafa',
  مصطفي: 'Mostafa',
  طارق: 'Tarek',
  كريم: 'Karim',
  كرم: 'Karam',
  سعيد: 'Saeed',
  سعد: 'Saad',
  وليد: 'Waleed',
  شريف: 'Sherif',
  هيثم: 'Haitham',
  تامر: 'Tamer',
  ياسر: 'Yasser',
  هشام: 'Hesham',
  حسام: 'Hossam',
  عادل: 'Adel',
  علاء: 'Alaa',
  اسامة: 'Osama',
  أسامة: 'Osama',
  اسلام: 'Islam',
  إسلام: 'Islam',
  ايمن: 'Ayman',
  أيمن: 'Ayman',
  سمير: 'Samir',
  سامح: 'Sameh',
  رامي: 'Ramy',
  رامى: 'Ramy',
  ماجد: 'Maged',
  جمال: 'Gamal',
  صلاح: 'Salah',
  فاروق: 'Farouk',
  منصور: 'Mansour',
  المنصور: 'El-Mansour',
  السيد: 'El-Sayed',
  سيد: 'Sayed',
  عبدالله: 'Abdullah',
  عبدالرحمن: 'Abdelrahman',
  عبدالعزيز: 'Abdelaziz',
  عبدالحميد: 'Abdelhamid',
  عبدالمجيد: 'Abdelmagid',
  فاطمة: 'Fatima',
  فاطمه: 'Fatima',
  سارة: 'Sara',
  ساره: 'Sara',
  مريم: 'Mariam',
  نورهان: 'Nourhan',
  نور: 'Nour',
  هدى: 'Hoda',
  هبة: 'Heba',
  هبه: 'Heba',
  دينا: 'Dina',
  رانيا: 'Rania',
  منى: 'Mona',
  مني: 'Mona',
  ياسمين: 'Yasmin',
  اميرة: 'Amira',
  أميرة: 'Amira',
  ايمان: 'Eman',
  إيمان: 'Eman',
  آية: 'Aya',
  اية: 'Aya',
  زينب: 'Zeinab',
  عائشة: 'Aisha',
  اسماء: 'Asmaa',
  أسماء: 'Asmaa',
  شيماء: 'Shaimaa',
  مها: 'Maha',
  غادة: 'Ghada',
  امل: 'Amal',
  أمل: 'Amal',
  نهى: 'Noha',
  سلمى: 'Salma',
  سلمي: 'Salma',
  ملك: 'Malak',
  جنى: 'Jana',
  ليلى: 'Laila',
  رحاب: 'Rehab',
  سمر: 'Samar',
  رضوى: 'Radwa',
  الزهراء: 'El-Zahraa',
  الشناوي: 'El-Shenawy',
  الشناوى: 'El-Shenawy',
  المصري: 'El-Masry',
  حسني: 'Hosny',
  حسنى: 'Hosny',
  فتحي: 'Fathy',
  فتحى: 'Fathy',
  حمدي: 'Hamdy',
  حمدى: 'Hamdy',
  فوزي: 'Fawzy',
  فوزى: 'Fawzy',
  مجدي: 'Magdy',
  مجدى: 'Magdy',
};

const CHAR_MAP = {
  ا: 'a', أ: 'a', إ: 'e', آ: 'a', ى: 'a', ة: 'a',
  ب: 'b', ت: 't', ث: 'th', ج: 'g', ح: 'h', خ: 'kh',
  د: 'd', ذ: 'z', ر: 'r', ز: 'z', س: 's', ش: 'sh',
  ص: 's', ض: 'd', ط: 't', ظ: 'z', ع: 'a', غ: 'gh',
  ف: 'f', ق: 'k', ك: 'k', ل: 'l', م: 'm', ن: 'n',
  ه: 'h', و: 'o', ي: 'y', ئ: 'e', ؤ: 'o', ء: '',
};

function capitalize(word) {
  if (!word) return '';
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/**
 * Convert Arabic full name into clean English transliteration automatically.
 */
export function transliterateArabicName(arabicText) {
  const cleaned = String(arabicText || '').trim().replace(/[\u064B-\u065F]/g, '');
  if (!cleaned) return '';

  const words = cleaned.split(/\s+/);
  const converted = words.map((word) => {
    if (NAME_DICTIONARY[word]) return NAME_DICTIONARY[word];
    if (/^[a-zA-Z0-9\-_.]+$/.test(word)) return word;

    let prefix = '';
    let rest = word;
    if (rest.startsWith('ال') && rest.length > 3) {
      prefix = 'El-';
      rest = rest.slice(2);
      if (NAME_DICTIONARY[rest]) return prefix + NAME_DICTIONARY[rest];
    }

    let out = '';
    for (let i = 0; i < rest.length; i++) {
      const ch = rest[i];
      if (i === 0 && ch === 'و') {
        out += 'w';
      } else if (i === rest.length - 1 && ch === 'ي') {
        out += 'y';
      } else if (CHAR_MAP[ch] !== undefined) {
        out += CHAR_MAP[ch];
      } else {
        out += ch;
      }
    }
    return prefix + capitalize(out);
  });

  return converted.filter(Boolean).join(' ');
}

const WEEKDAYS_AR = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * Format "YYYY-MM-DD HH:mm" or "YYYY-MM-DD" into a detailed Arabic/English string
 * e.g. "يوم الثلاثاء، التاريخ 2026-12-01 الساعة 10:30 صباحاً"
 */
export function formatInterviewDateTime(raw, isAr = true) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (!m) return s;
  const datePart = `${m[1]}-${m[2]}-${m[3]}`;
  const dObj = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const dayIdx = Number.isNaN(dObj.getTime()) ? -1 : dObj.getDay();
  const dayLabel = dayIdx >= 0 ? (isAr ? `يوم ${WEEKDAYS_AR[dayIdx]}، ` : `${WEEKDAYS_EN[dayIdx]}, `) : '';
  if (m[4] === undefined) {
    return isAr ? `${dayLabel}التاريخ ${datePart}` : `${dayLabel}Date ${datePart}`;
  }
  const h24 = Number(m[4]);
  const mm = m[5];
  const isPm = h24 >= 12;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  if (isAr) {
    return `${dayLabel}التاريخ ${datePart} الساعة ${h12}:${mm} ${isPm ? 'مساءً' : 'صباحاً'}`;
  }
  return `${dayLabel}Date ${datePart} at ${h12}:${mm} ${isPm ? 'PM' : 'AM'}`;
}
