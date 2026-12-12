-- Пять выборок на текущую дату (Москва). Для произвольного периода
-- замените today/tomorrow на :start/:end. Выезд не входит в интервал.

-- 1. Свободные номера
WITH period AS (SELECT date('now','+3 hours') AS start,date('now','+3 hours','+1 day') AS end)
SELECT r.* FROM rooms r, period p
WHERE NOT EXISTS(SELECT 1 FROM stays s WHERE s.room=r.number AND s.status='active' AND s.start<p.end AND max(s.end,p.end)>p.start)
AND NOT EXISTS(SELECT 1 FROM bookings b WHERE b.room=r.number AND b.status='reserved' AND b.start<p.end AND b.end>p.start)
ORDER BY r.number;

-- 2. Свободные мужские места (второе место, подселение)
SELECT r.number,1 AS free_places FROM rooms r
JOIN stays s ON s.room=r.number AND s.status='active'
JOIN guests g ON g.id=s.guest_id
WHERE r.capacity=2 AND s.sharing=1 AND g.gender='male'
AND (SELECT count(*) FROM stays x WHERE x.room=r.number AND x.status='active')=1
AND NOT EXISTS(SELECT 1 FROM bookings b WHERE b.room=r.number AND b.status='reserved' AND b.start<date('now','+3 hours','+1 day') AND b.end>date('now','+3 hours'))
ORDER BY r.number;

-- 3. Свободные женские места
SELECT r.number,1 AS free_places FROM rooms r
JOIN stays s ON s.room=r.number AND s.status='active'
JOIN guests g ON g.id=s.guest_id
WHERE r.capacity=2 AND s.sharing=1 AND g.gender='female'
AND (SELECT count(*) FROM stays x WHERE x.room=r.number AND x.status='active')=1
AND NOT EXISTS(SELECT 1 FROM bookings b WHERE b.room=r.number AND b.status='reserved' AND b.start<date('now','+3 hours','+1 day') AND b.end>date('now','+3 hours'))
ORDER BY r.number;

-- 4. Проживающие гости с частной целью приезда
SELECT g.name,g.gender,s.room,s.start,s.end FROM guests g
JOIN stays s ON s.guest_id=g.id WHERE s.status='active' AND s.purpose='private' ORDER BY g.name;

-- 5. Забронированные номера на сегодня
SELECT r.number,r.category,b.start,b.end,g.name,b.people FROM rooms r
JOIN bookings b ON b.room=r.number JOIN guests g ON g.id=b.guest_id
WHERE b.status='reserved' AND b.start<date('now','+3 hours','+1 day') AND b.end>date('now','+3 hours') ORDER BY r.number;
