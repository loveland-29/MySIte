export const reportDefinitions = [
  {
    "id": "1",
    "title": "Свободные номера",
    "group": "operations",
    "period": false,
    "sql": "SELECT * FROM v_free_rooms"
  },
  {
    "id": "2",
    "title": "Свободные мужские места",
    "group": "operations",
    "period": false,
    "sql": "SELECT * FROM v_male_places"
  },
  {
    "id": "3",
    "title": "Свободные женские места",
    "group": "operations",
    "period": false,
    "sql": "SELECT * FROM v_female_places"
  },
  {
    "id": "4",
    "title": "Забронированные номера",
    "group": "operations",
    "period": false,
    "sql": "SELECT * FROM v_reserved_rooms"
  },
  {
    "id": "5",
    "title": "Занятые номера",
    "group": "operations",
    "period": false,
    "sql": "SELECT number,floor,category,capacity,occupied FROM v_room_status WHERE occupied>0"
  },
  {
    "id": "6",
    "title": "Частично занятые номера",
    "group": "operations",
    "period": false,
    "sql": "SELECT number,floor,category,capacity,occupied FROM v_room_status WHERE occupied>0 AND occupied<capacity"
  },
  {
    "id": "7",
    "title": "Загруженность по этажам",
    "group": "operations",
    "period": false,
    "sql": "SELECT * FROM v_floor_occupancy"
  },
  {
    "id": "8",
    "title": "Загруженность по категориям",
    "group": "operations",
    "period": false,
    "sql": "SELECT * FROM v_room_type_occupancy"
  },
  {
    "id": "9",
    "title": "Загруженность за период",
    "group": "operations",
    "period": true,
    "sql": "WITH RECURSIVE days(day) AS (SELECT ?1 UNION ALL SELECT date(day,'+1 day') FROM days WHERE day<?2), used AS (SELECT day,count(DISTINCT s.room) occupied FROM days LEFT JOIN stays s ON s.start<=day AND (CASE WHEN s.status='completed' THEN max(date(s.checked_out_at,'+3 hours'),date(s.start,'+1 day')) ELSE min(date('now','+3 hours','+1 day'),max(s.end,date('now','+3 hours','+1 day'))) END)>day GROUP BY day) SELECT day,occupied,(SELECT count(*) FROM rooms) rooms,round(100.0*occupied/nullif((SELECT count(*) FROM rooms),0),2) percent FROM used WHERE day<=date('now','+3 hours')"
  },
  {
    "id": "10",
    "title": "История использования номера",
    "group": "operations",
    "period": true,
    "sql": "SELECT name,gender,room,start,end,purpose,status FROM v_guest_history WHERE start BETWEEN ?1 AND ?2"
  },
  {
    "id": "11",
    "title": "Частные приезды",
    "group": "operations",
    "period": false,
    "sql": "SELECT name,gender,room,start,end,purpose,status FROM v_private_guests"
  },
  {
    "id": "12",
    "title": "Командировки",
    "group": "operations",
    "period": false,
    "sql": "SELECT name,gender,room,start,end,purpose,status FROM v_business_guests"
  },
  {
    "id": "13",
    "title": "Проживающие гости",
    "group": "operations",
    "period": false,
    "sql": "SELECT name,gender,room,start,end,purpose,status FROM v_guest_history WHERE status='active'"
  },
  {
    "id": "14",
    "title": "История проживания",
    "group": "operations",
    "period": true,
    "sql": "SELECT name,gender,room,start,end,purpose,status FROM v_guest_history WHERE start BETWEEN ?1 AND ?2"
  },
  {
    "id": "15",
    "title": "Постоянные гости",
    "group": "operations",
    "period": false,
    "sql": "SELECT name,visits FROM v_repeat_guests"
  },
  {
    "id": "16",
    "title": "Заезды сегодня",
    "group": "operations",
    "period": false,
    "sql": "SELECT name,gender,room,start,end,purpose,status FROM v_today_arrivals"
  },
  {
    "id": "17",
    "title": "Выезды сегодня",
    "group": "operations",
    "period": false,
    "sql": "SELECT name,gender,room,start,end,purpose,status FROM v_today_departures"
  },
  {
    "id": "18",
    "title": "Просроченные выезды",
    "group": "operations",
    "period": false,
    "sql": "SELECT name,gender,room,start,end,purpose,status FROM v_overdue_stays"
  },
  {
    "id": "19",
    "title": "Продления проживания",
    "group": "operations",
    "period": true,
    "sql": "SELECT a.created_at,s.name,a.detail FROM audit a JOIN staff s ON s.id=a.actor WHERE a.action='extend' AND date(a.created_at,'+3 hours') BETWEEN ?1 AND ?2"
  },
  {
    "id": "20",
    "title": "История переселений",
    "group": "operations",
    "period": true,
    "sql": "SELECT t.created_at,g.name,a.room old_room,b.room new_room FROM stay_transfers t JOIN stays a ON a.id=t.old_stay_id JOIN stays b ON b.id=t.new_stay_id JOIN guests g ON g.id=a.guest_id WHERE date(t.created_at,'+3 hours') BETWEEN ?1 AND ?2"
  },
  {
    "id": "21",
    "title": "Активные бронирования",
    "group": "operations",
    "period": false,
    "sql": "SELECT b.room,g.name,b.start,b.end,b.status FROM bookings b JOIN guests g ON g.id=b.guest_id WHERE b.status='reserved'"
  },
  {
    "id": "22",
    "title": "Отменённые бронирования",
    "group": "operations",
    "period": false,
    "sql": "SELECT b.room,g.name,b.start,b.end,b.status FROM bookings b JOIN guests g ON g.id=b.guest_id WHERE b.status='cancelled'"
  },
  {
    "id": "23",
    "title": "Завершённые бронирования",
    "group": "operations",
    "period": false,
    "sql": "SELECT b.room,g.name,b.start,b.end,b.status FROM bookings b JOIN guests g ON g.id=b.guest_id WHERE b.status='checked_in' AND NOT EXISTS(SELECT 1 FROM stays s WHERE s.booking_id=b.id AND s.status='active')"
  },
  {
    "id": "24",
    "title": "Просроченные бронирования",
    "group": "operations",
    "period": false,
    "sql": "SELECT b.room,g.name,b.start,b.end,b.status FROM bookings b JOIN guests g ON g.id=b.guest_id WHERE b.status='reserved' AND b.start<date('now','+3 hours')"
  },
  {
    "id": "25",
    "title": "Статистика бронирований",
    "group": "operations",
    "period": true,
    "sql": "SELECT * FROM v_booking_statistics WHERE day BETWEEN ?1 AND ?2"
  },
  {
    "id": "26",
    "title": "Полученные платежи",
    "group": "finance",
    "period": true,
    "sql": "SELECT * FROM v_daily_revenue WHERE day BETWEEN ?1 AND ?2"
  },
  {
    "id": "27",
    "title": "Задолженности гостей",
    "group": "finance",
    "period": false,
    "sql": "SELECT guest_name,debt FROM v_guest_debts"
  },
  {
    "id": "28",
    "title": "История платежей",
    "group": "finance",
    "period": true,
    "sql": "SELECT p.created_at,v.guest_name,p.amount_kopecks,p.method FROM payments p JOIN v_invoice_balance v ON v.id=p.invoice_id WHERE date(p.created_at,'+3 hours') BETWEEN ?1 AND ?2"
  },
  {
    "id": "29",
    "title": "Выставленные счета",
    "group": "finance",
    "period": true,
    "sql": "SELECT guest_name,room,created_at,total,paid FROM v_invoice_balance WHERE date(created_at,'+3 hours') BETWEEN ?1 AND ?2"
  },
  {
    "id": "30",
    "title": "Неоплаченные счета",
    "group": "finance",
    "period": false,
    "sql": "SELECT guest_name,room,total,paid,total-paid debt FROM v_invoice_balance WHERE total>paid"
  },
  {
    "id": "31",
    "title": "Платежи по категориям",
    "group": "finance",
    "period": true,
    "sql": "SELECT r.category,sum(p.amount_kopecks) received FROM payments p JOIN invoices i ON i.id=p.invoice_id JOIN stays s ON s.id=i.stay_id JOIN rooms r ON r.number=s.room WHERE date(p.created_at,'+3 hours') BETWEEN ?1 AND ?2 GROUP BY r.category"
  },
  {
    "id": "32",
    "title": "Способы оплаты",
    "group": "finance",
    "period": true,
    "sql": "SELECT method,count(*) count,sum(amount_kopecks) received FROM payments WHERE date(created_at,'+3 hours') BETWEEN ?1 AND ?2 GROUP BY method"
  },
  {
    "id": "33",
    "title": "Популярность услуг",
    "group": "services",
    "period": false,
    "sql": "SELECT * FROM v_service_popularity"
  },
  {
    "id": "34",
    "title": "Начисления за услуги",
    "group": "finance",
    "period": false,
    "sql": "SELECT * FROM v_service_revenue"
  },
  {
    "id": "35",
    "title": "Незавершённые заказы",
    "group": "services",
    "period": false,
    "sql": "SELECT o.description,o.quantity,s.room,o.created_at FROM service_orders o JOIN stays s ON s.id=o.stay_id WHERE o.status='pending'"
  },
  {
    "id": "36",
    "title": "История заказов",
    "group": "services",
    "period": true,
    "sql": "SELECT description,quantity,status,created_at FROM service_orders WHERE date(created_at,'+3 hours') BETWEEN ?1 AND ?2"
  },
  {
    "id": "37",
    "title": "Номера, требующие уборки",
    "group": "cleaning",
    "period": false,
    "sql": "SELECT room,created_at,status FROM cleaning_tasks WHERE status='pending' AND (?3 IS NULL OR assignee=?3)"
  },
  {
    "id": "38",
    "title": "Номера на ремонте",
    "group": "repair",
    "period": false,
    "sql": "SELECT room,description,created_at,status FROM maintenance_requests WHERE status='open' AND (?3 IS NULL OR assignee=?3)"
  },
  {
    "id": "39",
    "title": "Выполненные задания сотрудников",
    "group": "management",
    "period": false,
    "sql": "SELECT 'Уборка' kind,name,count,hours FROM v_cleaning_statistics UNION ALL SELECT 'Ремонт',name,count,hours FROM v_maintenance_statistics"
  },
  {
    "id": "40",
    "title": "Журнал действий",
    "group": "management",
    "period": true,
    "sql": "SELECT a.created_at,s.name,a.action,a.detail FROM audit a JOIN staff s ON s.id=a.actor WHERE date(a.created_at,'+3 hours') BETWEEN ?1 AND ?2"
  }
];
export function allowedReport(role:string,group:string){if(['developer','manager'].includes(role))return true;if(role==='admin')return ['operations','services','cleaning','repair'].includes(group);if(role==='accountant')return ['finance','services'].includes(group);return (role==='housekeeper'&&group==='cleaning')||(role==='technician'&&group==='repair');}
