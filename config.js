// แก้ค่าในไฟล์นี้ไฟล์เดียว
window.CONFIG = {
  // วางลิงก์ Web app จาก Apps Script (ลงท้ายด้วย /exec)
  // ถ้าเว้นว่าง เว็บจะทำงานแบบ "โหมดทดลอง" และไม่บันทึกข้อมูลจริง
  API_URL: 'https://script.google.com/macros/s/AKfycbz-ibEEi20IZjlzev0Ax3JwScPP2ngEvLmtSgP0Fk_fqDOWFLZEgbX8NUwi0aQE0D6BHA/exec',

  // เบอร์โทรแอดมินที่จะแสดงบนเว็บ เช่น '081-234-5678'
  ADMIN_PHONE: '',

  // ดึงข้อมูลใหม่ทุกกี่วินาที (ไม่ควรต่ำกว่า 10)
  REFRESH_SECONDS: 15
};
