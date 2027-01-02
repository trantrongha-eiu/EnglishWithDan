// One list for the pages and the server, which prices the orders with it
import BOOKS from '../../../../backend/constants/studentBooks.json';

export { BOOKS };
export const priceVnd = (n) => `${n.toLocaleString('vi-VN')}đ`;
