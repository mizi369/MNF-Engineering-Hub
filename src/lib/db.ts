
import { 
  Booking, Employee, Payroll, InventoryItem, SaleRecord, Expense, 
  Customer, Promotion, Invoice, Quotation,
  AiQuestion, AiAnswer, AiMapping, AiTraining, AiLock, AiLearningLog, ServicePrice, BlockedSlot
} from '../types';
import { db as firestore, auth } from '../service/firebase';
import { 
  collection, 
  doc, 
  getDocs, 
  getDoc, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  where,
  onSnapshot
} from 'firebase/firestore';

export const TABLES = {
  BOOKINGS: 'mnf_bookings',
  EMPLOYEES: 'mnf_employees',
  PAYROLL: 'mnf_payroll',
  INVENTORY: 'mnf_inventory',
  SALES: 'mnf_sales',
  EXPENSES: 'mnf_expenses',
  CUSTOMERS: 'mnf_customers',
  PROMOTIONS: 'mnf_promotions',
  AI_QUESTIONS: 'mnf_ai_questions',
  AI_ANSWERS: 'mnf_ai_answers',
  AI_MAPPINGS: 'mnf_ai_mappings',
  AI_TRAINING: 'mnf_ai_training',
  AI_LOCKS: 'mnf_ai_locks',
  AI_LEARNING_LOGS: 'mnf_ai_learning_logs',
  SERVICES: 'mnf_services',
  BLOCKED_SLOTS: 'mnf_blocked_slots',
  TIME_SLOTS: 'mnf_time_slots',
  TEAMS: 'mnf_teams',
  CHAT_LOGS: 'mnf_chat_logs',
  SETTINGS: 'mnf_settings',
  TEMPLATES: 'mnf_templates',
  DOCUMENTS: 'mnf_documents',
  TRANSACTIONS: 'mnf_transactions'
};

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export const db = {
  // Initialize: Fetch all data from Firestore and cache in LocalStorage for sync reads
  init: async () => {
    console.log('[DB] Starting Full Sync from Firestore...');
    try {
        const tableKeys = Object.values(TABLES);
        
        await Promise.all(tableKeys.map(async (table) => {
            try {
                const snapshot = await getDocs(collection(firestore, table));
                const data = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }));
                localStorage.setItem(table, JSON.stringify(data));
            } catch (error) {
                // If permission denied or missing collection, we might get an error
                // We handle it silently for the sync unless it's critical
                if (!localStorage.getItem(table)) localStorage.setItem(table, '[]');
            }
        }));
        
        console.log('[DB] Sync Complete.');
        return true;
    } catch (e) {
        console.error('[DB] Critical Sync Error:', e);
        return false;
    }
  },

  // Synchronous Read (from Cache)
  getAll: <T>(table: string): T[] => {
    try {
      const data = localStorage.getItem(table);
      let items = data ? JSON.parse(data) : [];
      return items;
    } catch (e) {
      console.error(`Error reading table ${table}`, e);
      return [];
    }
  },

  getById: <T extends { id: string | number }>(table: string, id: string | number): T | undefined => {
    const items = db.getAll<T>(table);
    return items.find(i => i.id === id || i.id?.toString() === id.toString());
  },

  // Async Write (Firestore + Cache Update)
  insert: async <T>(table: string, item: T) => {
    const newItem = { ...item } as any;
    if (!newItem.id) {
        newItem.id = Date.now().toString() + Math.floor(Math.random() * 1000).toString();
    }
    const id = newItem.id.toString();

    try {
        await setDoc(doc(firestore, table, id), newItem);
        
        // Update local cache
        const items = db.getAll<T>(table);
        items.push(newItem);
        localStorage.setItem(table, JSON.stringify(items));

        console.log(`[DB] Inserted into ${table}`);
        return { error: null };
    } catch (e: any) {
        handleFirestoreError(e, OperationType.WRITE, table);
        return { error: e };
    }
  },

  update: async <T extends { id: string | number }>(table: string, id: string | number, updates: Partial<T>) => {
    const idStr = id.toString();
    try {
        await updateDoc(doc(firestore, table, idStr), updates as any);
        
        // Optimistic Update
        const items = db.getAll<T>(table);
        const index = items.findIndex(i => i.id.toString() === idStr);
        if (index !== -1) {
          items[index] = { ...items[index], ...updates };
          localStorage.setItem(table, JSON.stringify(items));
        }

        console.log(`[DB] Updated ${table} : ${id}`);
        return { error: null };
    } catch (e: any) {
        handleFirestoreError(e, OperationType.UPDATE, table);
        return { error: e };
    }
  },

  delete: async <T extends { id: string | number }>(table: string, id: string | number) => {
    const idStr = id.toString();
    try {
        await deleteDoc(doc(firestore, table, idStr));
        
        // Update local cache
        const items = db.getAll<T>(table);
        const filtered = items.filter(i => i.id.toString() !== idStr);
        localStorage.setItem(table, JSON.stringify(filtered));

        console.log(`[DB] Deleted from ${table} : ${id}`);
        return { error: null };
    } catch (e: any) {
        handleFirestoreError(e, OperationType.DELETE, table);
        return { error: e };
    }
  },

  // Customer sync logic logic preserved
  syncCustomer: async (data: { name: string; phone: string; address?: string }) => {
    if (!data.phone) return;
    
    try {
      const customers = db.getAll<Customer>(TABLES.CUSTOMERS);
      const existing = customers.find(c => c.phone === data.phone);
      
      if (existing) {
        if (existing.name !== data.name || (data.address && existing.address !== data.address)) {
          await db.update<any>(TABLES.CUSTOMERS, existing.id, {
            name: data.name,
            address: data.address || existing.address,
            lastService: new Date().toISOString().split('T')[0]
          });
        }
      } else {
        await db.insert<any>(TABLES.CUSTOMERS, {
          name: data.name,
          phone: data.phone,
          address: data.address || '',
          totalSpent: 0,
          lastService: new Date().toISOString().split('T')[0]
        });
      }
    } catch (e) {
      console.error('[DB] Customer Sync Error:', e);
    }
  },

  // Stat calculation logic preserved
  getStats: () => {
    const documents = db.getAll<any>(TABLES.DOCUMENTS);
    const invoices = documents.filter(d => d.type === 'invoice');
    const sales = db.getAll<any>(TABLES.SALES);
    const quotations = documents.filter(d => d.type === 'quotation');
    const bookings = db.getAll<Booking>(TABLES.BOOKINGS);
    const knowledgeCount = db.getAll(TABLES.AI_MAPPINGS).length;
    const customersCount = db.getAll(TABLES.CUSTOMERS).length;
    const employeesCount = db.getAll(TABLES.EMPLOYEES).length;
    const payroll = db.getAll<any>(TABLES.PAYROLL);
    const expenses = db.getAll<any>(TABLES.EXPENSES);
    const teams = db.getAll<any>(TABLES.TEAMS);

    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const currentMonthName = monthNames[currentMonth];

    const totalInvoices = invoices.length;
    const totalQuotations = quotations.length;
    
    const paidInvoicesAmount = invoices
      .filter(d => d.status === 'Paid')
      .reduce((sum, d) => sum + (d.total || 0), 0);
    
    const paidSalesAmount = sales
      .filter(s => s.status === 'Paid')
      .reduce((sum, s) => sum + (s.amount || s.total || 0), 0);

    const paidAmount = paidInvoicesAmount + paidSalesAmount;

    const pendingInvoicesAmount = invoices
      .filter(d => d.status !== 'Paid')
      .reduce((sum, d) => sum + (d.total || 0), 0);
    
    const pendingSalesAmount = sales
      .filter(s => s.status !== 'Paid')
      .reduce((sum, s) => sum + (s.amount || s.total || 0), 0);

    const pendingAmount = pendingInvoicesAmount + pendingSalesAmount;

    const monthlyPayroll = payroll.filter(p => p.month === currentMonthName && p.year.toString() === currentYear.toString());
    const grossSalary = monthlyPayroll.reduce((sum, p) => sum + (p.basic_salary || p.basic || 0), 0);
    const totalEpf = monthlyPayroll.reduce((sum, p) => sum + (p.epf_employee || p.epfEmp || p.epf || 0), 0);
    const totalSocso = monthlyPayroll.reduce((sum, p) => sum + (p.socso_employee || p.socsoEmp || p.socso || 0), 0);
    const netPayable = monthlyPayroll.reduce((sum, p) => sum + (p.net || p.net_salary || 0), 0);
    const monthlyPayrollCost = netPayable; 

    const activeTeams = teams.filter((t: any) => t.active || t.status === 'active').length;

    const monthlyExpenses = expenses.filter(e => {
      const d = new Date(e.date);
      return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
    });
    const totalBelanjaBulanIni = monthlyExpenses.reduce((sum, e) => sum + (e.cost || e.amount || 0), 0);
    
    const fuelExpenses = monthlyExpenses.filter(e => e.type === 'fuel');
    const kekerapanIsiMinyak = fuelExpenses.length;
    const totalFuelCost = fuelExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);
    const purataSekaliIsi = kekerapanIsiMinyak > 0 ? totalFuelCost / kekerapanIsiMinyak : 0;

    const today = now.toISOString().split('T')[0];
    const todayBookings = bookings.filter(b => b.date === today).length;
    
    const inventory = db.getAll<any>(TABLES.INVENTORY);
    const inventoryCount = inventory.length;
    const lowStockCount = inventory.filter(i => i.stock <= 5).length;
    const totalInventoryValue = inventory.reduce((sum, i) => sum + (i.buyPrice * i.stock), 0);

    const monthlyInvoiceSales = invoices
      .filter(s => {
        const d = new Date(s.date);
        return d.getMonth() === currentMonth && d.getFullYear() === currentYear && s.status === 'Paid';
      })
      .reduce((sum, s) => sum + (s.total || 0), 0);

    const monthlyDirectSales = sales
      .filter(s => {
        const d = new Date(s.created_at || s.date);
        return d.getMonth() === currentMonth && d.getFullYear() === currentYear && s.status === 'Paid';
      })
      .reduce((sum, s) => sum + (s.amount || s.total || 0), 0);

    const monthlySales = monthlyInvoiceSales + monthlyDirectSales;

    return {
      monthlySales,
      todayBookings,
      knowledgeCount,
      customersCount,
      employeesCount,
      totalInvoices,
      totalQuotations,
      paidAmount,
      pendingAmount,
      monthlyPayrollCost,
      activeTeams,
      grossSalary,
      totalEpf,
      totalSocso,
      netPayable,
      totalBelanjaBulanIni,
      kekerapanIsiMinyak,
      purataSekaliIsi,
      inventoryCount,
      lowStockCount,
      totalInventoryValue
    };
  },

  getTableStats: () => {
    return Object.entries(TABLES).map(([key, tableName]) => {
      const data = db.getAll(tableName);
      return {
        name: tableName,
        records: data.length,
        size: (JSON.stringify(data).length / 1024).toFixed(2) + ' KB',
        status: 'Healthy',
        lastSync: 'Masa Nyata'
      };
    });
  },

  saveSetting: async (key: string, value: any) => {
    const settings = db.getAll<any>(TABLES.SETTINGS);
    const id = key.replace(/[^a-zA-Z0-9]/g, '_');
    
    try {
        await setDoc(doc(firestore, TABLES.SETTINGS, id), { key, value });
        
        const index = settings.findIndex(s => s.key === key);
        if (index !== -1) {
          settings[index].value = value;
        } else {
          settings.push({ id, key, value });
        }
        localStorage.setItem(TABLES.SETTINGS, JSON.stringify(settings));
    } catch (e) {
        handleFirestoreError(e, OperationType.WRITE, TABLES.SETTINGS);
    }
  },

  getSetting: (key: string, defaultValue: any = null) => {
    const settings = db.getAll<any>(TABLES.SETTINGS);
    const setting = settings.find(s => s.key === key);
    return setting ? setting.value : defaultValue;
  }
};
