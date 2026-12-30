/*
  Sri Lankan NIC (National Identity Card) number helpers (P07 automatic checks).

  Two formats exist:
    Old (before 2016): 9 digits + V or X   e.g. 851234567V
                       YY  DDD  SSS C  V
    New (since 2016):  12 digits          e.g. 198512304567
                       YYYY DDD SSSS C

  DDD is the day of the year the person was born. Women add 500 to it.
  The NIC office always counts February as 29 days, even in years that are not leap years.

  PRIVACY: these functions only read the number. They never log it or store it anywhere.
*/

// Days in each month, counting February as 29 days (the NIC rule above)
const NIC_MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const OLD_FORMAT = /^(\d{2})(\d{3})(\d{4})[VX]$/; // 9 digits + V/X
const NEW_FORMAT = /^(\d{4})(\d{3})(\d{5})$/;     // 12 digits

const isLeapYear = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

// Turns a birth date into the NIC day number (1-366). Uses the UTC date so the
// result does not change with the computer's time zone.
function nicDayNumber(date) {
  const month = date.getUTCMonth(); // 0 = January
  let day = date.getUTCDate();
  for (let m = 0; m < month; m += 1) day += NIC_MONTH_DAYS[m];
  return day;
}

/*
  Builds a NIC number for FAKE seed data only.
    dateOfBirth: Date, gender: 'male' | 'female' | other, serial: any whole number
    format: 'old' (only for people born 1900-1999) or 'new'
*/
function makeNic(dateOfBirth, gender, serial, format = 'new') {
  const year = dateOfBirth.getUTCFullYear();
  const day = nicDayNumber(dateOfBirth) + (gender === 'female' ? 500 : 0);
  const ddd = String(day).padStart(3, '0');

  if (format === 'old' && year >= 1900 && year <= 1999) {
    const sss = String(serial % 10000).padStart(4, '0'); // 3-digit serial + check digit
    return `${String(year).slice(2)}${ddd}${sss}V`;
  }
  const rest = String(serial % 100000).padStart(5, '0'); // 4-digit serial + check digit
  return `${year}${ddd}${rest}`;
}

/*
  Reads a NIC number.
  Returns { valid: true, format, birthDate: 'YYYY-MM-DD', gender }
       or { valid: false, reason } where reason is 'format' or 'birth_day'.
*/
function parseNic(raw) {
  const nic = String(raw ?? '').trim().toUpperCase().replace(/\s/g, '');

  let year;
  let dayCode;
  let format;
  let m = nic.match(OLD_FORMAT);
  if (m) {
    year = 1900 + Number(m[1]); // the old format was only issued to people born in the 1900s
    dayCode = Number(m[2]);
    format = 'old';
  } else {
    m = nic.match(NEW_FORMAT);
    if (!m) return { valid: false, reason: 'format' };
    year = Number(m[1]);
    dayCode = Number(m[2]);
    format = 'new';
  }

  // Women: 501-866, men: 1-366. Anything else is not a real NIC.
  const gender = dayCode > 500 ? 'female' : 'male';
  let day = gender === 'female' ? dayCode - 500 : dayCode;
  if (day < 1 || day > 366) return { valid: false, reason: 'birth_day' };

  // Walk through the months to find the birth month and day
  let month = 0;
  while (day > NIC_MONTH_DAYS[month]) {
    day -= NIC_MONTH_DAYS[month];
    month += 1;
  }
  // 29 February only exists in a leap year
  if (month === 1 && day === 29 && !isLeapYear(year)) {
    return { valid: false, reason: 'birth_day' };
  }

  const birthDate = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { valid: true, format, birthDate, gender };
}

export { makeNic, parseNic, nicDayNumber };
