-- İsimdeki harf emojisi (owners, 27 Dec 2026: "aynı A niye birinde siyah diğerinde kırmızı"): 🅰 🅱 🅾 🅿 without the
-- colour mark (U+FE0F) are drawn as black text. New names get it when they are saved (display-name.mjs colorLetters);
-- this gives it to the ones saved before. Plain letters aren't touched, and a name whose marks don't fit 40 characters
-- (as the app counts them: an emoji is two) stays as it is, or its owner couldn't save their profile.
UPDATE users u SET name = n.name
  FROM (SELECT id, regexp_replace(name, U&'([\+01F170\+01F171\+01F17E\+01F17F])[\FE0E\FE0F]?', U&'\\1\FE0F', 'g') AS name
          FROM users WHERE name ~ U&'[\+01F170\+01F171\+01F17E\+01F17F]') n
 WHERE n.id = u.id AND n.name <> u.name
   AND char_length(n.name) + char_length(regexp_replace(n.name, U&'[^\+010000-\+10FFFF]', '', 'g')) <= 40;
