import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  ShoppingCart,
  Plus,
  Trash2,
  Save,
  Search,
  ChevronRight,
  History,
  X,
  Truck,
  Package,
  ArrowUpRight,
  Printer,
  FileText,
  User,
  Calendar,
  DollarSign,
  Download,
  ChevronLeft
} from 'lucide-react';
import { InventoryItem, Sale, SaleItem, Customer } from '../types';
import { cn, roundPrice, generateUUID, formatPeriodDisplay } from '../lib/utils';
import { motion, AnimatePresence } from 'motion/react';
import XLSX from 'xlsx-js-style';
import { printElementCrossPlatform, exportWorkbookCrossPlatform } from '../lib/printAndExport';

interface SalesViewProps {
  inventory: InventoryItem[];
  onSave: (sale: any) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  salesHistory: Sale[];
  customers: Customer[];
}

const formatCurrency = (value: number) => {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(value);
};

// Helper Terbilang
const terbilang = (n: number): string => {
  const core = (num: number): string => {
    num = Math.floor(num);
    if (num < 0) return "Minus " + core(Math.floor(-num));
    const words = ["", "Satu", "Dua", "Tiga", "Empat", "Lima", "Enam", "Tujuh", "Delapan", "Sembilan", "Sepuluh", "Sebelas"];
    let res = "";
    if (num < 12) res = words[num];
    else if (num < 20) res = core(num - 10) + " Belas";
    else if (num < 100) res = core(Math.floor(num / 10)) + " Puluh " + core(num % 10);
    else if (num < 200) res = "Seratus " + core(num - 100);
    else if (num < 1000) res = core(Math.floor(num / 100)) + " Ratus " + core(num % 100);
    else if (num < 2000) res = "Seribu " + core(num - 1000);
    else if (num < 1000000) res = core(Math.floor(num / 1000)) + " Ribu " + core(num % 1000);
    else if (num < 1000000000) res = core(Math.floor(num / 1000000)) + " Juta " + core(num % 1000000);
    else if (num < 1000000000000) res = core(Math.floor(num / 1000000000)) + " Miliar " + core(num % 1000000000);
    else if (num < 1000000000000000) res = core(Math.floor(num / 1000000000000)) + " Triliun " + core(num % 1000000000000);
    return res.trim();
  };
  if (n === 0) return "Nol Rupiah";
  return core(n).replace(/\s+/g, ' ').trim() + " Rupiah";
};

interface SaleItemRowProps {
  item: any;
  inventory: InventoryItem[];
  onUpdate: (updates: any) => void;
  onRemove: () => void;
}

const SaleItemRow = React.memo(({ item, inventory, onUpdate, onRemove }: SaleItemRowProps) => {
  const [tempVolume, setTempVolume] = useState(item.volume?.toString() || '');
  const [tempPrice, setTempPrice] = useState(item.sale_price_per_m3?.toString() || '');
  const [tempLogs, setTempLogs] = useState(item.total_logs?.toString() || '0');

  useEffect(() => {
    setTempVolume(item.volume?.toString() || '');
    setTempPrice(item.sale_price_per_m3?.toString() || '');
    setTempLogs(item.total_logs?.toString() || '0');
  }, [item.id, item.volume, item.sale_price_per_m3, item.total_logs]);

  const availableTypes = Array.from(new Set(inventory.filter(i => i.total_logs > 0).map(i => i.wood_type)));
  const availableLengths = Array.from(new Set(inventory.filter(i => i.wood_type === item.wood_type && i.total_logs > 0).map(i => i.length)));
  const availableConditions = Array.from(new Set(inventory.filter(i => i.wood_type === item.wood_type && (!item.length || i.length === Number(item.length)) && i.total_logs > 0).map(i => i.condition_val)));
  const availableGroups = Array.from(new Set(inventory.filter(i => i.wood_type === item.wood_type && (!item.length || i.length === Number(item.length)) && (!item.condition || i.condition_val === item.condition) && i.total_logs > 0).map(i => i.diameter_group)));

  const selectedInv = inventory.find(i =>
    i.wood_type === item.wood_type &&
    i.diameter_group === item.diameter_group &&
    i.length === Number(item.length) &&
    i.condition_val === item.condition
  );

  const handleBlur = (field: string, value: string) => {
    if (field === 'volume') {
      const val = Math.max(0, parseFloat(value) || 0);
      onUpdate({ volume: val });
      setTempVolume(val.toString());
    } else if (field === 'price') {
      const val = Math.max(0, parseInt(value) || 0);
      onUpdate({ sale_price_per_m3: val });
      setTempPrice(val.toString());
    } else if (field === 'logs') {
      const val = Math.max(0, parseInt(value) || 0);
      onUpdate({ total_logs: val });
      setTempLogs(val.toString());
    }
  };

  const isX = item.condition === 'X' || item.diameter_group === 'X' || item.diameter_group === '<10';

  return (
    <div className="p-6 bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm grid grid-cols-1 md:grid-cols-12 gap-4 items-end relative group hover:border-zinc-300 dark:hover:border-zinc-700 transition-all">
      <div className="md:col-span-2">
        <label className="text-[10px] font-bold text-zinc-400 uppercase block mb-1">Jenis Kayu</label>
        <select
          className="input-field w-full dark:bg-zinc-900 dark:text-white"
          value={item.wood_type}
          onChange={(e) => onUpdate({ wood_type: e.target.value, length: 0, condition: '', diameter_group: '' })}
        >
          <option value="" className="dark:bg-zinc-900">Pilih...</option>
          {availableTypes.map(t => <option key={t} value={t} className="dark:bg-zinc-900">{t}</option>)}
        </select>
      </div>
      <div className="md:col-span-1">
        <label className="text-[10px] font-bold text-zinc-400 uppercase block mb-1">Pjg</label>
        <select
          className="input-field w-full dark:bg-zinc-900 dark:text-white"
          value={item.length || ''}
          onChange={(e) => onUpdate({ length: e.target.value, condition: '', diameter_group: '' })}
          disabled={!item.wood_type}
        >
          <option value="" className="dark:bg-zinc-900">...</option>
          {availableLengths.map(l => <option key={l} value={l} className="dark:bg-zinc-900">{l}</option>)}
        </select>
      </div>
      <div className="md:col-span-1">
        <label className="text-[10px] font-bold text-zinc-400 uppercase block mb-1">Kondisi</label>
        <select
          className="input-field w-full dark:bg-zinc-900 dark:text-white text-xs"
          value={item.condition || ''}
          onChange={(e) => onUpdate({ condition: e.target.value, diameter_group: '' })}
          disabled={!item.length}
        >
          <option value="" className="dark:bg-zinc-900">Pilih...</option>
          {availableConditions.map(c => <option key={c} value={c} className="dark:bg-zinc-900">{c}</option>)}
        </select>
      </div>
      <div className="md:col-span-2">
        <label className="text-[10px] font-bold text-zinc-400 uppercase block mb-1">Diameter</label>
        <select
          className="input-field w-full dark:bg-zinc-900 dark:text-white"
          value={item.diameter_group}
          onChange={(e) => onUpdate({ diameter_group: e.target.value })}
          disabled={!item.condition}
        >
          <option value="" className="dark:bg-zinc-900">Pilih...</option>
          {availableGroups.map(g => <option key={g} value={g} className="dark:bg-zinc-900">{g}</option>)}
        </select>
      </div>
      <div className={isX ? "md:col-span-2" : "md:col-span-1"}>
        <label className="text-[10px] font-bold text-zinc-400 uppercase block mb-1">Batang</label>
        <input
          type="number"
          min="0"
          className="input-field w-full font-mono dark:bg-zinc-900 dark:text-white"
          placeholder="0"
          value={tempLogs}
          onChange={(e) => setTempLogs(e.target.value)}
          onBlur={(e) => handleBlur('logs', e.target.value)}
        />
        {selectedInv && (
          <p className="text-[9px] text-zinc-400 mt-1">Stok: {selectedInv.total_logs}</p>
        )}
      </div>
      {!isX && (
        <div className="md:col-span-2">
          <label className="text-[10px] font-bold text-zinc-400 uppercase block mb-1">Volume (m³)</label>
          <input
            type="number"
            min="0"
            step="0.001"
            className="input-field w-full font-mono dark:bg-zinc-900 dark:text-white"
            placeholder="0.000"
            value={tempVolume}
            onChange={(e) => setTempVolume(e.target.value)}
            onBlur={(e) => handleBlur('volume', e.target.value)}
          />
          {selectedInv && (
            <p className="text-[9px] text-zinc-400 mt-1">Stok: {selectedInv.total_volume.toFixed(3)} m³</p>
          )}
        </div>
      )}
      <div className={isX ? "md:col-span-3" : "md:col-span-2"}>
        <label className="text-[10px] font-bold text-zinc-400 uppercase block mb-1">
          {isX ? 'Harga Jual / Batang' : 'Harga Jual / m³'}
        </label>
        <div className="relative">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 text-xs">Rp</span>
          <input
            type="number"
            min="0"
            className="input-field w-full pl-8 font-mono dark:bg-zinc-900 dark:text-white"
            placeholder="0"
            value={tempPrice}
            onChange={(e) => setTempPrice(e.target.value)}
            onBlur={(e) => handleBlur('price', e.target.value)}
          />
        </div>
        {selectedInv && (
          <p className="text-[9px] text-emerald-600 dark:text-emerald-400 mt-1 truncate">Modal: {formatCurrency(selectedInv.avg_price)}{isX ? '/batang' : '/m³'}</p>
        )}
      </div>
      <div className="md:col-span-1 flex justify-end">
        <button
          onClick={onRemove}
          className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition-colors"
        >
          <Trash2 size={20} />
        </button>
      </div>
    </div>
  );
});

export default function SalesView({ inventory, onSave, onDelete, salesHistory, customers }: SalesViewProps) {
  const [showForm, setShowForm] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const [period, setPeriod] = useState<'all' | 'hari' | 'minggu' | 'bulan' | 'tahun'>('all');
  const [selectedDate, setSelectedDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [showYearDropdown, setShowYearDropdown] = useState(false);
  const dateInputRef = useRef<HTMLInputElement>(null);

  const handlePeriodChange = (newPeriod: 'all' | 'hari' | 'minggu' | 'bulan' | 'tahun') => {
    setPeriod(newPeriod);
    setCurrentPage(1);
    if (newPeriod === 'tahun') {
      setShowYearDropdown(true);
    } else if (newPeriod !== 'all') {
      setTimeout(() => {
        try {
          dateInputRef.current?.showPicker();
        } catch (e) {
          console.error(e);
        }
      }, 50);
    }
  };
  const [customerName, setCustomerName] = useState('');
  const [saleDate, setSaleDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [saleItems, setSaleItems] = useState<any[]>([]);
  const [paymentStatus, setPaymentStatus] = useState<'lunas' | 'piutang'>('lunas');
  const [amountPaid, setAmountPaid] = useState<number>(0);
  const [dueDate, setDueDate] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  const isWithinPeriod = (dateStr: string) => {
    if (!dateStr) return false;
    const d = new Date(dateStr).getTime();
    switch (period) {
      case 'hari': {
        const dDate = new Date(dateStr).toISOString().split('T')[0];
        return dDate === selectedDate;
      }
      case 'minggu': {
        const start = new Date(selectedDate);
        const day = start.getDay();
        const diff = start.getDate() - day + (day === 0 ? -6 : 1);
        start.setDate(diff);
        start.setHours(0, 0, 0, 0);
        const end = new Date(start);
        end.setDate(end.getDate() + 6);
        end.setHours(23, 59, 59, 999);
        return d >= start.getTime() && d <= end.getTime();
      }
      case 'bulan': {
        const [selY, selM] = selectedDate.split('-');
        const dObj = new Date(dateStr);
        return dObj.getFullYear() === parseInt(selY) && (dObj.getMonth() + 1) === parseInt(selM);
      }
      case 'tahun': {
        const selY = selectedDate.split('-')[0];
        return new Date(dateStr).getFullYear() === parseInt(selY);
      }
      case 'all': return true;
      default: return true;
    }
  };

  const filteredHistory = salesHistory.filter(sale => {
    const matchesSearch = sale.customer_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         sale.id.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesSearch && isWithinPeriod(sale.date);
  });

  // Pagination logic
  const totalPages = Math.ceil(filteredHistory.length / itemsPerPage);
  const indexOfLastItem = currentPage * itemsPerPage;
  const indexOfFirstItem = indexOfLastItem - itemsPerPage;
  const currentItems = filteredHistory.slice(indexOfFirstItem, indexOfLastItem);

  const exportToExcel = () => {
    if (filteredHistory.length === 0) return;

    const todayStr = new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });

    const periodLabel = 
      period === 'hari' ? 'Hari Ini' :
      period === 'minggu' ? 'Minggu Ini' :
      period === 'bulan' ? 'Bulan Ini' :
      period === 'tahun' ? 'Tahun Ini' : 'Semua Waktu';

    // ======== Color Palette (matching the reports / mockup) ========
    const NAVY = '1B2A4A';
    const DARK_NAVY = '0F1D33';
    const GOLD = 'C8A951';
    const WHITE = 'FFFFFF';
    const LIGHT_GRAY = 'F2F4F8';
    const MID_GRAY = 'E8ECF1';
    const DARK_TEXT = '1B2A4A';
    const GREEN_TEXT = '2E7D32';
    const RED_TEXT = 'C62828';
    const BLUE_ACCENT = '1E88E5';
    const GREEN_ACCENT = '2E7D32';
    const TEAL_ACCENT = '00695C';

    const thinBorder = {
      top: { style: 'thin', color: { rgb: MID_GRAY } },
      bottom: { style: 'thin', color: { rgb: MID_GRAY } },
      left: { style: 'thin', color: { rgb: MID_GRAY } },
      right: { style: 'thin', color: { rgb: MID_GRAY } }
    } as any;

    // Cell factory helpers
    const titleCell = (v: string) => ({
      v, t: 's',
      s: {
        font: { bold: true, sz: 14, color: { rgb: WHITE }, name: 'Calibri' },
        fill: { fgColor: { rgb: NAVY } },
        alignment: { horizontal: 'center', vertical: 'center' }
      }
    });

    const subtitleCell = (v: string) => ({
      v, t: 's',
      s: {
        font: { bold: true, sz: 11, color: { rgb: GOLD }, name: 'Calibri' },
        fill: { fgColor: { rgb: NAVY } },
        alignment: { horizontal: 'center', vertical: 'center' }
      }
    });

    const dateSubtitleCell = (v: string) => ({
      v, t: 's',
      s: {
        font: { italic: true, sz: 9, color: { rgb: 'B0BEC5' }, name: 'Calibri' },
        fill: { fgColor: { rgb: NAVY } },
        alignment: { horizontal: 'center', vertical: 'center' }
      }
    });

    const sectionHeaderCell = (v: string) => ({
      v, t: 's',
      s: {
        font: { bold: true, sz: 11, color: { rgb: WHITE }, name: 'Calibri' },
        fill: { fgColor: { rgb: NAVY } },
        alignment: { horizontal: 'center', vertical: 'center' }
      }
    });

    const cardTitleCell = (v: string, bgColor: string) => ({
      v, t: 's',
      s: {
        font: { bold: true, sz: 9, color: { rgb: WHITE }, name: 'Calibri' },
        fill: { fgColor: { rgb: bgColor } },
        alignment: { horizontal: 'center', vertical: 'center' }
      }
    });

    const cardValueCell = (v: string, bgColor: string) => ({
      v, t: 's',
      s: {
        font: { bold: true, sz: 14, color: { rgb: WHITE }, name: 'Calibri' },
        fill: { fgColor: { rgb: bgColor } },
        alignment: { horizontal: 'center', vertical: 'center' }
      }
    });

    const tableHeaderCell = (v: string, align: string = 'center') => ({
      v, t: 's',
      s: {
        font: { bold: true, sz: 10, color: { rgb: WHITE }, name: 'Calibri' },
        fill: { fgColor: { rgb: BLUE_ACCENT } },
        alignment: { horizontal: align, vertical: 'center', wrapText: true },
        border: thinBorder
      }
    });

    const dataCell = (v: string, isEven: boolean = false, align: string = 'left', bold: boolean = false, fontColor: string = DARK_TEXT) => ({
      v, t: 's',
      s: {
        font: { sz: 10, color: { rgb: fontColor }, name: 'Calibri', bold },
        fill: { fgColor: { rgb: isEven ? LIGHT_GRAY : WHITE } },
        alignment: { horizontal: align, vertical: 'center' },
        border: thinBorder
      }
    });

    const totalRowCell = (v: string, align: string = 'left') => ({
      v, t: 's',
      s: {
        font: { bold: true, sz: 10, color: { rgb: WHITE }, name: 'Calibri' },
        fill: { fgColor: { rgb: DARK_NAVY } },
        alignment: { horizontal: align, vertical: 'center' },
        border: thinBorder
      }
    });

    const emptyCell = () => ({
      v: '', t: 's',
      s: { fill: { fgColor: { rgb: WHITE } } }
    });

    // -------- Calculations --------
    const totalTransactions = filteredHistory.length;
    let totalRevenue = 0;
    let totalProfit = 0;
    const uniqueCustomers = new Set<string>();

    filteredHistory.forEach(sale => {
      const rev = Number(sale.total_revenue || 0);
      const prof = Number(sale.total_profit || 0);
      totalRevenue += rev;
      totalProfit += prof;
      if (sale.customer_name) {
        uniqueCustomers.add(sale.customer_name);
      }
    });

    const averageMargin = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;
    const customerCount = uniqueCustomers.size;

    // Customer Recap Map
    const customerRecapMap: Record<string, { count: number, revenue: number, profit: number }> = {};
    filteredHistory.forEach(sale => {
      const name = sale.customer_name || 'Umum';
      const rev = Number(sale.total_revenue || 0);
      const prof = Number(sale.total_profit || 0);
      if (!customerRecapMap[name]) {
        customerRecapMap[name] = { count: 0, revenue: 0, profit: 0 };
      }
      customerRecapMap[name].count += 1;
      customerRecapMap[name].revenue += rev;
      customerRecapMap[name].profit += prof;
    });

    const customerRecap = Object.entries(customerRecapMap).map(([name, stats]) => {
      const margin = stats.revenue > 0 ? (stats.profit / stats.revenue) * 100 : 0;
      return {
        name,
        count: stats.count,
        revenue: stats.revenue,
        profit: stats.profit,
        margin
      };
    }).sort((a, b) => b.revenue - a.revenue);

    // -------- Build Workbook Data Array --------
    const wsData: any[] = [];
    const merges: any[] = [];
    let row = 0;

    const padRow = (arr: any[]) => {
      while (arr.length < 8) arr.push(emptyCell());
      return arr;
    };

    // 1. Header block
    wsData.push(padRow([titleCell('🪵 LAPORAN RIWAYAT PENJUALAN')]));
    merges.push({ s: { r: row, c: 0 }, e: { r: row, c: 7 } });
    row++;

    wsData.push(padRow([subtitleCell('BERKAH KAJENG')]));
    merges.push({ s: { r: row, c: 0 }, e: { r: row, c: 7 } });
    row++;

    wsData.push(padRow([dateSubtitleCell(`Tanggal Ekspor: ${todayStr}  |  Periode: ${periodLabel}  |  Total Transaksi: ${totalTransactions}`)]));
    merges.push({ s: { r: row, c: 0 }, e: { r: row, c: 7 } });
    row++;

    // Spacer
    wsData.push(padRow([]));
    row++;

    // 2. Ringkasan Keuangan
    wsData.push(padRow([sectionHeaderCell('📊 RINGKASAN KEUANGAN')]));
    merges.push({ s: { r: row, c: 0 }, e: { r: row, c: 7 } });
    row++;

    // Cards headers
    wsData.push(padRow([
      cardTitleCell('Total Pendapatan', BLUE_ACCENT), emptyCell(),
      cardTitleCell('Total Est. Laba', GREEN_ACCENT), emptyCell(),
      cardTitleCell('Margin Rata-rata', TEAL_ACCENT), emptyCell(),
      cardTitleCell('Jumlah Pelanggan', DARK_NAVY), emptyCell()
    ]));
    merges.push({ s: { r: row, c: 0 }, e: { r: row, c: 1 } });
    merges.push({ s: { r: row, c: 2 }, e: { r: row, c: 3 } });
    merges.push({ s: { r: row, c: 4 }, e: { r: row, c: 5 } });
    merges.push({ s: { r: row, c: 6 }, e: { r: row, c: 7 } });
    row++;

    // Cards values
    wsData.push(padRow([
      cardValueCell(formatCurrency(totalRevenue), BLUE_ACCENT), emptyCell(),
      cardValueCell(formatCurrency(totalProfit), GREEN_ACCENT), emptyCell(),
      cardValueCell(`${averageMargin.toFixed(1)}%`, TEAL_ACCENT), emptyCell(),
      cardValueCell(`${customerCount} Pelanggan`, DARK_NAVY), emptyCell()
    ]));
    merges.push({ s: { r: row, c: 0 }, e: { r: row, c: 1 } });
    merges.push({ s: { r: row, c: 2 }, e: { r: row, c: 3 } });
    merges.push({ s: { r: row, c: 4 }, e: { r: row, c: 5 } });
    merges.push({ s: { r: row, c: 6 }, e: { r: row, c: 7 } });
    row++;

    // Spacer
    wsData.push(padRow([]));
    row++;

    // 3. Detail Transaksi
    wsData.push(padRow([sectionHeaderCell('📑 DETAIL TRANSAKSI PENJUALAN')]));
    merges.push({ s: { r: row, c: 0 }, e: { r: row, c: 7 } });
    row++;

    // Keterangan Margin
    const captionCell = {
      v: 'Keterangan Margin:  ● >= 40% (Tinggi)   ◑ 15-39% (Sedang)   ○ < 15% (Rendah)',
      t: 's',
      s: {
        font: { italic: true, sz: 9, color: { rgb: '757575' }, name: 'Calibri' },
        alignment: { horizontal: 'left', vertical: 'center' }
      }
    };
    wsData.push(padRow([captionCell]));
    merges.push({ s: { r: row, c: 0 }, e: { r: row, c: 7 } });
    row++;

    // Table Headers
    wsData.push(padRow([
      tableHeaderCell('No'),
      tableHeaderCell('ID Transaksi'),
      tableHeaderCell('Tanggal'),
      tableHeaderCell('Nama Pelanggan'),
      tableHeaderCell('Total Pendapatan', 'right'),
      tableHeaderCell('Est. Laba', 'right'),
      tableHeaderCell('Margin (%)', 'right'),
      tableHeaderCell('Indikator')
    ]));
    row++;

    // Table Data
    filteredHistory.forEach((sale, idx) => {
      const isEven = idx % 2 === 1;
      const saleRevenue = Number(sale.total_revenue || 0);
      const saleProfit = Number(sale.total_profit || 0);
      const margin = saleRevenue > 0 ? (saleProfit / saleRevenue) * 100 : 0;
      
      let marginColor = DARK_TEXT;
      let indicator = '◑';
      let indicatorColor = DARK_TEXT;

      if (margin >= 40) {
        marginColor = GREEN_TEXT;
        indicator = '●';
        indicatorColor = GREEN_TEXT;
      } else if (margin < 15) {
        marginColor = RED_TEXT;
        indicator = '○';
        indicatorColor = RED_TEXT;
      }

      wsData.push(padRow([
        dataCell(String(idx + 1), isEven, 'center'),
        { v: sale.id, t: 's', s: { font: { sz: 8, italic: true, color: { rgb: '757575' }, name: 'Calibri' }, fill: { fgColor: { rgb: isEven ? LIGHT_GRAY : WHITE } }, border: thinBorder } },
        dataCell(sale.date, isEven, 'center'),
        dataCell(sale.customer_name, isEven, 'left', true),
        dataCell(formatCurrency(saleRevenue), isEven, 'right', false, GREEN_TEXT),
        dataCell(formatCurrency(saleProfit), isEven, 'right', false, BLUE_ACCENT),
        dataCell(`${margin.toFixed(1)}%`, isEven, 'right', true, marginColor),
        dataCell(indicator, isEven, 'center', true, indicatorColor)
      ]));
      row++;
    });

    // Total Row
    wsData.push(padRow([
      totalRowCell('TOTAL', 'left'),
      totalRowCell('', 'center'),
      totalRowCell('', 'center'),
      totalRowCell(`${totalTransactions} Transaksi`, 'center'),
      totalRowCell(formatCurrency(totalRevenue), 'right'),
      totalRowCell(formatCurrency(totalProfit), 'right'),
      totalRowCell(`${averageMargin.toFixed(1)}%`, 'right'),
      totalRowCell('', 'center')
    ]));
    merges.push({ s: { r: row, c: 0 }, e: { r: row, c: 2 } });
    row++;

    // Spacer
    wsData.push(padRow([]));
    row++;

    // 4. Rekap per Pelanggan
    wsData.push(padRow([sectionHeaderCell('📊 REKAP PER PELANGGAN')]));
    merges.push({ s: { r: row, c: 0 }, e: { r: row, c: 7 } });
    row++;

    // Rekap Headers
    wsData.push(padRow([
      tableHeaderCell('Nama Pelanggan', 'left'), emptyCell(),
      tableHeaderCell('Jumlah Transaksi'),
      tableHeaderCell('Total Pendapatan', 'right'),
      tableHeaderCell('Total Est. Laba', 'right'),
      tableHeaderCell('Margin Rata-rata', 'right')
    ]));
    merges.push({ s: { r: row, c: 0 }, e: { r: row, c: 1 } });
    row++;

    // Rekap Data Rows
    customerRecap.forEach((cust, idx) => {
      const isEven = idx % 2 === 1;
      let marginColor = DARK_TEXT;
      if (cust.margin >= 40) marginColor = GREEN_TEXT;
      else if (cust.margin < 15) marginColor = RED_TEXT;

      wsData.push(padRow([
        dataCell(cust.name, isEven, 'left', true), emptyCell(),
        dataCell(`${cust.count}x`, isEven, 'center'),
        dataCell(formatCurrency(cust.revenue), isEven, 'right', false, GREEN_TEXT),
        dataCell(formatCurrency(cust.profit), isEven, 'right', false, BLUE_ACCENT),
        dataCell(`${cust.margin.toFixed(1)}%`, isEven, 'right', true, marginColor)
      ]));
      merges.push({ s: { r: row, c: 0 }, e: { r: row, c: 1 } });
      row++;
    });

    // Spacer
    wsData.push(padRow([]));
    row++;

    // Footer
    const footerTextCell = {
      v: `Laporan ini digenerate secara otomatis — Berkah Kajeng © ${new Date().getFullYear()}`,
      t: 's',
      s: {
        font: { italic: true, sz: 8, color: { rgb: '9E9E9E' }, name: 'Calibri' },
        alignment: { horizontal: 'center', vertical: 'center' }
      }
    };
    wsData.push(padRow([footerTextCell]));
    merges.push({ s: { r: row, c: 0 }, e: { r: row, c: 7 } });
    row++;

    // ======== Create workbook ========
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(wsData);

    ws['!merges'] = merges;
    ws['!cols'] = [
      { wch: 6 },   // No
      { wch: 38 },  // ID Transaksi
      { wch: 15 },  // Tanggal
      { wch: 24 },  // Nama Pelanggan
      { wch: 20 },  // Total Pendapatan
      { wch: 18 },  // Est. Laba
      { wch: 14 },  // Margin (%)
      { wch: 12 }   // Indikator
    ];

    // Row heights
    const rowHeights: any[] = [];
    for (let i = 0; i < row; i++) {
      if (i <= 2) {
        rowHeights.push({ hpt: i === 0 ? 32 : i === 1 ? 24 : 18 });
      } else if (i === 5 || i === 6) {
        rowHeights.push({ hpt: i === 5 ? 18 : 28 }); // card deck sizes
      } else {
        rowHeights.push({ hpt: 20 });
      }
    }
    ws['!rows'] = rowHeights;

    XLSX.utils.book_append_sheet(wb, ws, 'Riwayat Penjualan');

    const dateFileStr = (() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    })();

    exportWorkbookCrossPlatform(XLSX, wb, `Riwayat_Penjualan_BerkahKajeng_${periodLabel.replace(/\s/g, '_')}_${dateFileStr}.xlsx`);
  };

  const addItem = () => {
    setSaleItems([...saleItems, {
      id: generateUUID(),
      wood_type: '',
      diameter_group: '',
      length: 0,
      volume: 0,
      sale_price_per_m3: 0,
      total_logs: 0,
      condition: ''
    }]);
  };

  const removeItem = (id: string) => {
    setSaleItems(saleItems.filter(item => item.id !== id));
  };

  const updateItem = (id: string, updates: any) => {
    setSaleItems(saleItems.map(item => item.id === id ? { ...item, ...updates } : item));
  };

  const totals = useMemo(() => {
    const rawTotals = saleItems.reduce((acc, item) => {
      const isX = item.condition === 'X' || item.diameter_group === 'X' || item.diameter_group === '<10';
      const vol = isX ? 0 : Number(item.volume || 0);
      const rev = isX 
        ? (Number(item.total_logs || 0) * Number(item.sale_price_per_m3 || 0))
        : (vol * Number(item.sale_price_per_m3 || 0));
        
      return {
        volume: acc.volume + vol,
        revenue: acc.revenue + rev
      };
    }, { volume: 0, revenue: 0 });

    return { ...rawTotals, revenue: roundPrice(rawTotals.revenue) };
  }, [saleItems]);

  const handleSubmit = async () => {
    if (!customerName || saleItems.length === 0) {
      alert('Mohon lengkapi data pembeli dan item penjualan.');
      return;
    }

    for (const item of saleItems) {
      const isX = item.condition === 'X' || item.diameter_group === 'X' || item.diameter_group === '<10';
      if (!item.wood_type || !item.length || !item.condition || !item.diameter_group || !item.sale_price_per_m3) {
        alert('Mohon lengkapi semua atribut detail item (Jenis Kayu, Panjang, Kondisi, Diameter, Harga).');
        return;
      }
      
      if (isX && (!item.total_logs || item.total_logs <= 0)) {
        alert('Untuk kondisi X, jumlah Batang harus diisi lebih dari 0.');
        return;
      }

      if (!isX && (!item.volume || item.volume <= 0)) {
        alert('Untuk kondisi selain X, Volume (m³) harus diisi lebih dari 0.');
        return;
      }

      const inv = inventory.find(i =>
        i.wood_type === item.wood_type &&
        i.diameter_group === item.diameter_group &&
        i.length === Number(item.length) &&
        i.condition_val === item.condition
      );
      if (!inv || (!isX && inv.total_volume < item.volume) || (isX && inv.total_logs < item.total_logs)) {
        alert(`Stok tidak mencukupi untuk ${item.wood_type} ${item.diameter_group} L=${item.length} (${item.condition})`);
        return;
      }
    }

    setIsLoading(true);
    try {
      const isPiutang = paymentStatus === 'piutang';
      await onSave({
        id: generateUUID(),
        customer_name: customerName,
        date: saleDate,
        items: saleItems,
        total_revenue: totals.revenue,
        payment_status: isPiutang ? 'piutang' : 'lunas',
        amount_paid: isPiutang ? Math.min(totals.revenue, Math.max(0, Number(amountPaid || 0))) : totals.revenue,
        due_date: isPiutang && dueDate ? dueDate : null,
      });
      setShowForm(false);
      setCustomerName('');
      setSaleItems([]);
      setPaymentStatus('lunas');
      setAmountPaid(0);
      setDueDate('');
    } catch (error) {
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  };

  const handlePrint = () => {
    printElementCrossPlatform('#printable-nota', {
      title: 'Nota Penjualan Berkah Kajeng',
      fileName: `Nota_Penjualan_${selectedSale?.customer_name || 'Pelanggan'}_${selectedSale?.date || 'F4'}`,
    });
  };

  return (
    <div className="p-4 md:p-6 space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-zinc-900 dark:text-white">Transaksi Penjualan</h1>
          <p className="text-xs md:text-sm text-zinc-500 dark:text-zinc-400">Catat pengiriman kayu ke pabrik atau pelanggan.</p>
        </div>
        <button
          onClick={() => setShowForm(true)}
          className="btn-primary flex items-center gap-2 w-full lg:w-auto justify-center"
        >
          <Plus size={20} />
          Buat Penjualan Baru
        </button>
      </div>

      {/* Sales History Table */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm overflow-hidden print:hidden">
        <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
          <h3 className="text-xs font-bold text-zinc-900 dark:text-white flex items-center gap-2 flex-wrap">
            <History size={16} className="text-zinc-400" />
            <span>Riwayat Penjualan Terakhir</span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400 border border-emerald-200/50 dark:border-emerald-900/50 select-none">
              <span className="w-1 h-1 rounded-full bg-emerald-500 animate-pulse" />
              Filter Aktif: {formatPeriodDisplay(selectedDate, period)}
            </span>
          </h3>
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-4 w-full lg:w-auto">
            <div className="bg-white dark:bg-zinc-900 p-1.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shadow-sm w-full lg:w-auto">
              <div className="flex bg-zinc-100 dark:bg-zinc-800/50 p-1 rounded-xl overflow-x-auto no-scrollbar">
                {[
                  { id: 'all', label: 'Semua Waktu' },
                  { id: 'hari', label: 'Hari Ini' },
                  { id: 'minggu', label: 'Minggu Ini' },
                  { id: 'bulan', label: 'Bulan Ini' },
                  { id: 'tahun', label: 'Tahun Ini' }
                ].map(opt => (
                  <button
                    key={opt.id}
                    onClick={() => handlePeriodChange(opt.id as any)}
                    className={cn(
                      "px-3 py-1.5 text-[10px] font-black rounded-lg transition-all whitespace-nowrap uppercase",
                      period === opt.id 
                        ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 shadow-lg scale-105" 
                        : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between sm:justify-start gap-2 px-2 border-t sm:border-t-0 sm:border-l border-zinc-200 dark:border-zinc-700 pt-2 sm:pt-0 sm:ml-1">
                <span className="sm:hidden text-[10px] font-bold text-zinc-400 uppercase tracking-widest">Pilih Tanggal:</span>
                <div className="relative flex items-center pl-6 min-w-[120px]">
                  <Calendar size={14} className="absolute left-1 text-zinc-400 pointer-events-none" />
                  
                  {period === 'tahun' ? (
                    <div className="relative">
                      <button
                        onClick={() => setShowYearDropdown(!showYearDropdown)}
                        className="text-[10px] font-bold text-zinc-700 dark:text-zinc-300 focus:outline-none select-none whitespace-nowrap"
                      >
                        {formatPeriodDisplay(selectedDate, period)}
                      </button>
                      {showYearDropdown && (
                        <>
                          <button
                            onClick={() => setShowYearDropdown(false)}
                            className="fixed inset-0 z-40 cursor-default focus:outline-none"
                            aria-label="Tutup pilihan tahun"
                          />
                          <div className="absolute right-0 mt-6 py-1 w-24 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl shadow-xl z-50 max-h-48 overflow-y-auto">
                            {Array.from({ length: 11 }, (_, i) => 2020 + i).map(year => (
                              <button
                                key={year}
                                onClick={() => {
                                  const [, m, d] = selectedDate.split('-');
                                  setSelectedDate(`${year}-${m || '01'}-${d || '01'}`);
                                  setShowYearDropdown(false);
                                }}
                                className="w-full text-left px-3 py-1.5 text-xs text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700 font-bold"
                              >
                                {year}
                              </button>
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                  ) : (
                    <>
                      <span className="text-[10px] font-bold text-zinc-700 dark:text-zinc-300 pointer-events-none select-none whitespace-nowrap">
                        {formatPeriodDisplay(selectedDate, period)}
                      </span>
                      <input
                        ref={dateInputRef}
                        type={period === 'bulan' ? 'month' : 'date'}
                        value={period === 'bulan' ? selectedDate.slice(0, 7) : selectedDate}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (period === 'bulan') {
                            setSelectedDate(val ? `${val}-01` : selectedDate);
                          } else {
                            setSelectedDate(val || selectedDate);
                          }
                          setCurrentPage(1);
                          if (period === 'all') setPeriod('hari');
                        }}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        style={{ opacity: 0, position: 'absolute', inset: 0, width: '100%', height: '100%', cursor: 'pointer', minWidth: 0, minHeight: 0 }}
                      />
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="relative flex-1 lg:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" size={16} />
              <input
                type="text"
                placeholder="Cari pelanggan..."
                className={cn("input-field w-full !pl-10 py-1.5 text-sm")}
                value={searchTerm}
                onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }}
              />
            </div>
            <button
              onClick={exportToExcel}
              className="p-2 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-800 transition-colors shrink-0"
              title="Export Excel"
            >
              <Download size={20} />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-zinc-50 dark:bg-zinc-800/50 border-b border-zinc-200 dark:border-zinc-800">
                <th className="px-6 py-4 text-[10px] font-bold text-zinc-400 uppercase tracking-widest">Tanggal</th>
                <th className="px-6 py-4 text-[10px] font-bold text-zinc-400 uppercase tracking-widest">Pelanggan</th>
                <th className="px-6 py-4 text-[10px] font-bold text-zinc-400 uppercase tracking-widest text-right">Total Pendapatan</th>
                <th className="px-6 py-4 text-[10px] font-bold text-zinc-400 uppercase tracking-widest text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {currentItems.map((sale) => (
                <tr key={sale.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors group">
                  <td className="px-6 py-4 text-sm font-medium text-zinc-600 dark:text-zinc-400">{sale.date}</td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                        <Truck size={16} />
                      </div>
                      <span className="font-bold text-zinc-900 dark:text-white">{sale.customer_name}</span>
                    </div>
                  </td>
                  <td className="px-6 py-4 text-right font-bold text-zinc-900 dark:text-white">{formatCurrency(roundPrice(sale.total_revenue))}</td>
                  <td className="px-6 py-4 text-right flex justify-end gap-2">
                    <button
                      onClick={() => setSelectedSale(sale)}
                      className="p-2 text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg transition-all"
                    >
                      <FileText size={20} />
                    </button>
                    <button
                      onClick={() => onDelete(sale.id)}
                      className="p-2 text-zinc-300 hover:text-red-500 md:opacity-0 md:group-hover:opacity-100 transition-all"
                    >
                      <Trash2 size={18} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="px-6 py-4 bg-zinc-50 dark:bg-zinc-800/30 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
            <p className="text-xs text-zinc-500">
              Menampilkan {indexOfFirstItem + 1}-{Math.min(indexOfLastItem, filteredHistory.length)} dari {filteredHistory.length} transaksi
            </p>
            <div className="flex gap-2">
              <button
                disabled={currentPage === 1}
                onClick={() => setCurrentPage(prev => prev - 1)}
                className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-700 disabled:opacity-30 hover:bg-white dark:hover:bg-zinc-800 transition-colors"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage(prev => prev + 1)}
                className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-700 disabled:opacity-30 hover:bg-white dark:hover:bg-zinc-800 transition-colors"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Sale Form Modal */}
      {showForm && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 md:p-6 print:hidden">
          <div className="absolute inset-0 bg-zinc-950/40 backdrop-blur-sm" onClick={() => setShowForm(false)} />
          <div className="relative w-full max-w-6xl bg-white dark:bg-zinc-900 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] border border-zinc-200 dark:border-zinc-800">
            <div className="p-4 md:p-6 border-b border-zinc-100 dark:border-zinc-800 flex justify-between items-center bg-zinc-900 text-white">
              <div className="flex items-center gap-3">
                <ShoppingCart size={24} />
                <h2 className="text-base md:text-lg font-bold">Input Penjualan Baru</h2>
              </div>
              <button onClick={() => setShowForm(false)} className="p-2 hover:bg-white/10 rounded-full transition-colors">
                <X size={20} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 md:p-8 space-y-8 dark:bg-zinc-950">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 p-6 bg-zinc-50 dark:bg-zinc-900 rounded-2xl border border-zinc-100 dark:border-zinc-800">
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest block mb-2">Nama Pelanggan / Pabrik</label>
                  <div className="relative">
                    <User className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-400" size={18} />
                    <select
                      className="input-field w-full pl-12 dark:bg-zinc-900 dark:text-white"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                    >
                      <option value="" className="dark:bg-zinc-900">Pilih Pelanggan...</option>
                      {customers.map(c => <option key={c.id} value={c.name} className="dark:bg-zinc-900">{c.name}</option>)}
                      <option value="Umum" className="dark:bg-zinc-900">Umum</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest block mb-2">Tanggal Penjualan</label>
                  <div className="relative">
                    <Calendar className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-400" size={18} />
                    <input
                      type="date"
                      className="input-field w-full pl-12 dark:bg-zinc-900 dark:text-white"
                      value={saleDate}
                      onChange={(e) => setSaleDate(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex justify-between items-center">
                  <h3 className="text-xs font-bold text-zinc-500 uppercase tracking-widest flex items-center gap-2">
                    <Package size={16} />
                    Detail Item Kayu
                  </h3>
                  <button
                    onClick={addItem}
                    className="btn-secondary py-2 px-4 flex items-center gap-2"
                  >
                    <Plus size={16} />
                    Tambah Item
                  </button>
                </div>

                <div className="space-y-4">
                  {saleItems.map((item, idx) => (
                    <SaleItemRow
                      key={item.id}
                      item={item}
                      inventory={inventory}
                      onUpdate={(updates) => updateItem(item.id, updates)}
                      onRemove={() => removeItem(item.id)}
                    />
                  ))}
                  {saleItems.length === 0 && (
                    <div className="text-center py-16 border-2 border-dashed border-zinc-100 dark:border-zinc-800 rounded-3xl bg-zinc-50/50 dark:bg-zinc-900/50">
                      <Package size={48} className="mx-auto text-zinc-200 dark:text-zinc-800 mb-3" />
                      <p className="text-zinc-400 font-medium">Belum ada item penjualan.</p>
                      <button onClick={addItem} className="text-zinc-900 dark:text-white font-bold text-sm mt-2 hover:underline">Tambah Item Sekarang</button>
                    </div>
                  )}
                </div>
              </div>

              {/* Pilihan Status Pembayaran Penjualan (Lunas / Piutang Pelanggan) */}
              <div className="p-6 bg-zinc-50 dark:bg-zinc-900 rounded-2xl border border-zinc-100 dark:border-zinc-800 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h4 className="text-xs font-bold text-zinc-900 dark:text-white uppercase tracking-widest">Metode & Status Pembayaran</h4>
                    <p className="text-xs text-zinc-500">Pilih Piutang / Tempo jika pelanggan membayar DP atau tempo.</p>
                  </div>
                  <div className="flex bg-zinc-200/70 dark:bg-zinc-800 p-1 rounded-xl gap-1 self-start">
                    <button
                      type="button"
                      onClick={() => { setPaymentStatus('lunas'); setAmountPaid(totals.revenue); }}
                      className={cn(
                        "px-4 py-2 rounded-lg text-xs font-bold transition-all",
                        paymentStatus === 'lunas'
                          ? "bg-emerald-600 text-white shadow-sm"
                          : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                      )}
                    >
                      Lunas
                    </button>
                    <button
                      type="button"
                      onClick={() => { setPaymentStatus('piutang'); setAmountPaid(0); }}
                      className={cn(
                        "px-4 py-2 rounded-lg text-xs font-bold transition-all",
                        paymentStatus === 'piutang'
                          ? "bg-amber-500 text-white shadow-sm"
                          : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                      )}
                    >
                      Piutang / Tempo
                    </button>
                  </div>
                </div>

                {paymentStatus === 'piutang' && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-zinc-200 dark:border-zinc-800">
                    <div>
                      <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest block mb-1.5">
                        Uang Muka / DP Diterima (Rp)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max={totals.revenue}
                        placeholder="Contoh: 5000000"
                        className="input-field w-full font-mono"
                        value={amountPaid || ''}
                        onChange={(e) => setAmountPaid(Math.min(totals.revenue, Math.max(0, Number(e.target.value || 0))))}
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest block mb-1.5">
                        Tanggal Jatuh Tempo
                      </label>
                      <input
                        type="date"
                        className="input-field w-full"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                      />
                    </div>
                    <div className="flex flex-col justify-center p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50">
                      <span className="text-[10px] font-bold text-amber-700 dark:text-amber-400 uppercase tracking-widest">Sisa Piutang Pelanggan</span>
                      <span className="text-lg font-mono font-black text-amber-600 dark:text-amber-400">
                        {formatCurrency(Math.max(0, totals.revenue - Number(amountPaid || 0)))}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="p-6 md:p-8 bg-zinc-900 text-white flex flex-col md:flex-row justify-between items-center gap-6">
              <div className="flex gap-12 w-full md:w-auto justify-around md:justify-start">
                <div>
                  <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-1">Total Volume</p>
                  <p className="text-xl md:text-2xl font-bold font-mono">{totals.volume.toFixed(3)} m³</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-1">Total Penjualan</p>
                  <p className="text-xl md:text-2xl font-bold text-emerald-400">{formatCurrency(totals.revenue)}</p>
                </div>
              </div>
              <button
                onClick={handleSubmit}
                disabled={isLoading}
                className={cn(
                  "bg-emerald-500 hover:bg-emerald-600 text-white h-14 px-10 rounded-2xl font-bold text-lg flex items-center gap-3 shadow-xl shadow-emerald-500/20 transition-all w-full md:w-auto justify-center",
                  isLoading && "opacity-50 cursor-not-allowed"
                )}
              >
                <Save size={24} />
                {isLoading ? 'Memproses...' : 'Simpan Transaksi'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Sale Detail / Nota Modal */}
      {selectedSale && createPortal(
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 md:p-6 overflow-y-auto print:static print:block print:p-0">
          <div className="absolute inset-0 bg-zinc-950/60 backdrop-blur-sm print:hidden" onClick={() => setSelectedSale(null)} />
          <div className="relative w-full max-w-3xl bg-white dark:bg-zinc-900 rounded-3xl shadow-2xl overflow-hidden flex flex-col my-auto border border-zinc-200 dark:border-zinc-800 print:max-w-none print:shadow-none print:border-none print:overflow-visible print:static">
            <div className="p-4 md:p-6 border-b border-zinc-100 dark:border-zinc-800 flex justify-between items-center bg-zinc-900 text-white print:hidden">
              <div className="flex items-center gap-3">
                <FileText size={24} />
                <h2 className="text-lg font-bold">Detail Nota Penjualan</h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handlePrint}
                  className="p-2 hover:bg-white/10 rounded-full transition-colors flex items-center gap-2 px-4"
                >
                  <Printer size={20} />
                  <span className="text-sm font-bold">Cetak (F4)</span>
                </button>
                <button onClick={() => setSelectedSale(null)} className="p-2 hover:bg-white/10 rounded-full transition-colors">
                  <X size={20} />
                </button>
              </div>
            </div>

            <div className="overflow-x-auto print:overflow-visible">
              <div id="printable-nota" className="min-w-[800px] w-full print:min-w-0 p-8 md:p-12 bg-white dark:bg-white text-zinc-900">
                <div className="flex justify-between items-start border-b-2 border-zinc-900 pb-8 mb-8">
                  <div>
                    <div className="flex items-center gap-3 mb-1">
                      <img src="/logo1.png" alt="Logo" className="w-10 h-12 object-contain" />
                      <h1 className="text-3xl font-black tracking-tighter text-zinc-900 uppercase">BERKAH KAJENG</h1>
                    </div>
                    <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">Pangkalan Kayu & Logistik</p>
                    <p className="text-[10px] text-zinc-600 mt-2 font-bold">Jl. Banjarnegara - Pagentan, Karanganyar, Singamerta, Kec. Sigaluh, Banjarnegara</p>
                    <p className="text-[10px] font-bold text-zinc-900">WhatsApp: 0852-2700-1122</p>
                  </div>
                  <div className="text-right">
                    <h2 className="text-xl font-bold text-zinc-900 mb-1">NOTA PENJUALAN</h2>
                    <p className="text-sm font-mono text-zinc-500">#{selectedSale.id.substring(0, 8).toUpperCase()}</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-12 mb-12">
                  <div>
                    <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-2">Pelanggan / Pabrik</p>
                    <p className="text-lg font-bold text-zinc-900">{selectedSale.customer_name}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-2">Tanggal Transaksi</p>
                    <p className="text-lg font-bold text-zinc-900">{selectedSale.date}</p>
                  </div>
                </div>

                <div className="mb-12">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b-2 border-zinc-900">
                        <th className="py-3 text-[10px] font-bold text-zinc-900 uppercase tracking-widest">Item / Jenis Kayu</th>
                        <th className="py-3 text-[10px] font-bold text-zinc-900 uppercase tracking-widest text-center">Vol/Btg</th>
                        <th className="py-3 text-[10px] font-bold text-zinc-900 uppercase tracking-widest text-right">Harga/Satuan</th>
                        <th className="py-3 text-[10px] font-bold text-zinc-900 uppercase tracking-widest text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {[...selectedSale.items].sort((a, b) => {
                        if (a.wood_type !== b.wood_type) return a.wood_type.localeCompare(b.wood_type);
                        if (a.length !== b.length) return Number(a.length) - Number(b.length);
                        if (a.condition !== b.condition) return (a.condition || '').localeCompare(b.condition || '');
                        return (a.diameter_group || '').localeCompare(b.diameter_group || '');
                      }).map((item, idx) => (
                        <tr key={idx}>
                          <td className="py-4">
                            <p className="font-bold text-zinc-900">{item.wood_type}</p>
                            <p className="text-xs text-zinc-500">D: {item.diameter_group} | P: {item.length} cm | {item.condition}</p>
                          </td>
                          <td className="py-4 text-center font-mono font-bold">
                            {(item.condition === 'X' || item.diameter_group === 'X' || item.diameter_group === '<10') ? `${item.total_logs || item.logs_deducted || 0} Btg` : `${(item.volume || 0).toFixed(3)} m³`}
                          </td>
                          <td className="py-4 text-right font-mono">{formatCurrency(item.sale_price_per_m3)}</td>
                          <td className="py-4 text-right font-bold text-zinc-900">{formatCurrency(item.subtotal_revenue || (item.volume * item.sale_price_per_m3))}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-zinc-900">
                        <td colSpan={2} className="py-6">
                          <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest">Terbilang</p>
                          <p className="text-sm font-bold text-zinc-900 italic"># {terbilang(roundPrice(selectedSale.total_revenue))} #</p>
                        </td>
                        <td className="py-6 text-right">
                          <p className="text-sm font-bold text-zinc-900">TOTAL</p>
                        </td>
                        <td className="py-6 text-right">
                          <p className="text-2xl font-black text-zinc-900">{formatCurrency(roundPrice(selectedSale.total_revenue))}</p>
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                <div className="grid grid-cols-2 gap-12 mt-20">
                  <div className="text-center">
                    <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-16">Penerima / Pelanggan</p>
                    <div className="w-48 border-b border-zinc-300 mx-auto"></div>
                    <p className="text-xs font-bold text-zinc-900 mt-2">( ............................ )</p>
                  </div>
                  <div className="text-center">
                    <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-16">Hormat Kami,</p>
                    <div className="w-48 border-b border-zinc-300 mx-auto"></div>
                    <p className="text-xs font-bold text-zinc-900 mt-2">BERKAH KAJENG ADMIN</p>
                  </div>
                </div>
                <div className="mt-20 pt-8 border-t border-zinc-100 text-center">
                  <p className="text-[10px] text-zinc-400 font-bold uppercase tracking-[0.2em]">Terima Kasih Atas Kepercayaan Anda</p>
                </div>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
