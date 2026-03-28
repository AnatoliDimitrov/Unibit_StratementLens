/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useCallback, useMemo } from 'react';
import { GoogleGenAI, Type, GenerateContentResponse } from "@google/genai";
import { 
  Upload, 
  FileText, 
  Download, 
  Loader2, 
  AlertCircle, 
  CheckCircle2, 
  X,
  Table as TableIcon,
  FileJson,
  PieChart as PieChartIcon,
  TrendingDown
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  PieChart, 
  Pie, 
  Cell, 
  Tooltip, 
  ResponsiveContainer, 
  Legend 
} from 'recharts';

// --- Types ---
// ... (rest of types)

interface Transaction {
  date: string;
  description: string;
  amount: number;
  category: string;
  notes: string;
}

interface ExtractionResult {
  transactions: Transaction[];
}

// --- Constants ---

const MODEL_NAME = "gemini-3-flash-preview";

// --- Components ---

export default function App() {
  const [files, setFiles] = useState<File[]>([]);
  const [isExtracting, setIsExtracting] = useState(false);
  const [processedCount, setProcessedCount] = useState(0);
  const [currentFileName, setCurrentFileName] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const droppedFiles = Array.from(e.dataTransfer.files);
      const validFiles = droppedFiles.filter(isValidFileType);
      
      if (validFiles.length > 0) {
        setFiles(prev => [...prev, ...validFiles]);
        setError(null);
      }
      
      if (validFiles.length < droppedFiles.length) {
        setError("Some files were skipped. Please only upload PDF or image files.");
      }
    }
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const selectedFiles = Array.from(e.target.files);
      setFiles(prev => [...prev, ...selectedFiles]);
      setError(null);
    }
  };

  const removeFile = (index: number) => {
    setFiles(prev => prev.filter((_, i) => i !== index));
  };

  const isValidFileType = (file: File) => {
    const validTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    return validTypes.includes(file.type);
  };

  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => {
        const base64String = (reader.result as string).split(',')[1];
        resolve(base64String);
      };
      reader.onerror = (error) => reject(error);
    });
  };

  const extractTransactions = async () => {
    if (files.length === 0) return;

    setIsExtracting(true);
    setProcessedCount(0);
    setError(null);
    setTransactions([]);

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
      let allTransactions: Transaction[] = [];

      // Process each file
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setCurrentFileName(file.name);
        
        const base64Data = await fileToBase64(file);

        const prompt = `Extract all transactions from this bank statement file: ${file.name}. 
        For each transaction, provide:
        - Date in YYYY-MM-DD format.
        - Description of the transaction.
        - Amount as a number (Positive for deposits/credits, Negative for expenses/debits).
        - Category (e.g., Groceries, Dining, Transport, Salary, Bills, Shopping, etc.).
        - Notes (any extra details like location or specific merchant info).

        Skip headers, totals, summaries, and non-transaction rows.
        If the document has multiple pages, extract from all of them.`;

        const response: GenerateContentResponse = await ai.models.generateContent({
          model: MODEL_NAME,
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    mimeType: file.type,
                    data: base64Data,
                  },
                },
              ],
            },
          ],
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                transactions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      date: { type: Type.STRING, description: "YYYY-MM-DD" },
                      description: { type: Type.STRING },
                      amount: { type: Type.NUMBER, description: "Positive for deposits, Negative for expenses" },
                      category: { type: Type.STRING },
                      notes: { type: Type.STRING },
                    },
                    required: ["date", "description", "amount", "category"],
                  },
                },
              },
              required: ["transactions"],
            },
          },
        });

        const result = JSON.parse(response.text || "{}") as ExtractionResult;
        if (result.transactions) {
          allTransactions = [...allTransactions, ...result.transactions];
        }
        
        setProcessedCount(i + 1);
      }

      if (allTransactions.length > 0) {
        // Sort by date descending
        allTransactions.sort((a, b) => b.date.localeCompare(a.date));
        setTransactions(allTransactions);
      } else {
        setError("No transactions found in the uploaded documents.");
      }
    } catch (err: any) {
      console.error("Extraction error:", err);
      setError(err.message || "An error occurred during extraction. Please try again.");
    } finally {
      setIsExtracting(false);
      setCurrentFileName(null);
    }
  };

  const downloadCSV = () => {
    if (transactions.length === 0) return;

    const headers = ["Date", "Description", "Amount", "Category", "Notes"];
    const csvContent = [
      headers.join(","),
      ...transactions.map(t => [
        t.date,
        `"${t.description.replace(/"/g, '""')}"`,
        t.amount,
        t.category,
        `"${(t.notes || "").replace(/"/g, '""')}"`
      ].join(","))
    ].join("\n");

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `bank_statement_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const stats = useMemo(() => {
    const income = transactions.filter(t => t.amount > 0).reduce((acc, t) => acc + t.amount, 0);
    const spending = transactions.filter(t => t.amount < 0).reduce((acc, t) => acc + Math.abs(t.amount), 0);
    const count = transactions.length;
    const net = transactions.reduce((acc, t) => acc + t.amount, 0);

    // Category data for PieChart (only spending)
    const categoryMap: Record<string, number> = {};
    transactions.filter(t => t.amount < 0).forEach(t => {
      const cat = t.category || "Uncategorized";
      categoryMap[cat] = (categoryMap[cat] || 0) + Math.abs(t.amount);
    });

    const categoryData = Object.entries(categoryMap)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);

    return { income, spending, count, net, categoryData };
  }, [transactions]);

  const COLORS = ['#2563eb', '#7c3aed', '#db2777', '#dc2626', '#ea580c', '#d97706', '#65a30d', '#059669', '#0891b2', '#4b5563'];

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#202124] font-sans selection:bg-blue-100">
      {/* Header */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="bg-blue-600 p-2 rounded-lg">
              <FileText className="text-white w-5 h-5" />
            </div>
            <h1 className="text-xl font-semibold tracking-tight">StatementLens</h1>
          </div>
          <div className="flex items-center gap-4">
            <span className="text-xs font-medium text-gray-500 uppercase tracking-widest bg-gray-100 px-2 py-1 rounded">
              Powered by Gemini 3 Flash
            </span>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          
          {/* Left Column: Upload & Controls */}
          <div className="lg:col-span-4 space-y-6">
            <section className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm">
              <h2 className="text-sm font-bold text-gray-400 uppercase tracking-wider mb-4">Upload Statement</h2>
              
              <div 
                className={`relative border-2 border-dashed rounded-xl p-8 transition-all duration-200 text-center ${
                  dragActive ? 'border-blue-500 bg-blue-50' : 'border-gray-300 hover:border-gray-400'
                } ${files.length > 0 ? 'bg-gray-50' : ''}`}
                onDragEnter={handleDrag}
                onDragLeave={handleDrag}
                onDragOver={handleDrag}
                onDrop={handleDrop}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  accept=".pdf,image/*"
                  multiple
                  onChange={handleFileChange}
                />
                
                {files.length === 0 ? (
                  <div className="space-y-4">
                    <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-full flex items-center justify-center mx-auto">
                      <Upload className="w-6 h-6" />
                    </div>
                    <div>
                      <button 
                        onClick={() => fileInputRef.current?.click()}
                        className="text-blue-600 font-semibold hover:underline"
                      >
                        Click to upload
                      </button>
                      <p className="text-sm text-gray-500 mt-1">or drag and drop</p>
                    </div>
                    <p className="text-xs text-gray-400">PDF, PNG, JPG or WEBP (max 20MB)</p>
                  </div>
                ) : (
                  <div className="space-y-4 max-h-[300px] overflow-y-auto pr-2">
                    {files.map((f, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-3 text-left bg-white p-3 rounded-xl border border-gray-200">
                        <div className="flex items-center gap-3 overflow-hidden">
                          <div className="bg-blue-50 p-2 rounded shrink-0">
                            <FileText className="w-5 h-5 text-blue-600" />
                          </div>
                          <div className="overflow-hidden">
                            <p className="text-sm font-medium truncate max-w-[180px]">{f.name}</p>
                            <p className="text-xs text-gray-500">{(f.size / 1024 / 1024).toFixed(2)} MB</p>
                          </div>
                        </div>
                        <button 
                          onClick={() => removeFile(idx)}
                          className="p-1 hover:bg-gray-100 rounded-full transition-colors shrink-0"
                        >
                          <X className="w-4 h-4 text-gray-400" />
                        </button>
                      </div>
                    ))}
                    <button 
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full py-2 text-xs font-semibold text-blue-600 border border-blue-100 rounded-lg hover:bg-blue-50 transition-colors"
                    >
                      + Add more files
                    </button>
                  </div>
                )}
              </div>

              <button
                disabled={files.length === 0 || isExtracting}
                onClick={extractTransactions}
                className={`w-full mt-6 py-3 px-4 rounded-xl font-semibold flex items-center justify-center gap-2 transition-all ${
                  files.length === 0 || isExtracting 
                    ? 'bg-gray-100 text-gray-400 cursor-not-allowed' 
                    : 'bg-blue-600 text-white hover:bg-blue-700 shadow-lg shadow-blue-200 active:scale-[0.98]'
                }`}
              >
                {isExtracting ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    Extracting from {files.length} {files.length === 1 ? 'file' : 'files'}...
                  </>
                ) : (
                  <>
                    <TableIcon className="w-5 h-5" />
                    Extract All Transactions
                  </>
                )}
              </button>
            </section>

            {error && (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-red-50 border border-red-100 p-4 rounded-xl flex gap-3"
              >
                <AlertCircle className="w-5 h-5 text-red-500 shrink-0" />
                <p className="text-sm text-red-700">{error}</p>
              </motion.div>
            )}

            <section className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm">
              <h2 className="text-sm font-bold text-gray-400 uppercase tracking-wider mb-4">Instructions</h2>
              <ul className="space-y-3 text-sm text-gray-600">
                <li className="flex gap-2">
                  <span className="text-blue-600 font-bold">1.</span>
                  Upload your bank statement (PDF or Image).
                </li>
                <li className="flex gap-2">
                  <span className="text-blue-600 font-bold">2.</span>
                  Click "Extract Transactions" to process.
                </li>
                <li className="flex gap-2">
                  <span className="text-blue-600 font-bold">3.</span>
                  Review the results in the table.
                </li>
                <li className="flex gap-2">
                  <span className="text-blue-600 font-bold">4.</span>
                  Export to CSV for your records.
                </li>
              </ul>
            </section>
          </div>

          {/* Right Column: Results Table */}
          <div className="lg:col-span-8 space-y-6">
            {/* Summary Section */}
            <AnimatePresence>
              {transactions.length > 0 && (
                <motion.div 
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="space-y-6"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
                      <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Total Records</p>
                      <p className="text-2xl font-bold text-gray-900">{stats.count}</p>
                    </div>
                    <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
                      <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Total Income</p>
                      <p className="text-2xl font-bold text-green-600">+{stats.income.toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
                    </div>
                    <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
                      <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Total Spending</p>
                      <p className="text-2xl font-bold text-red-600">-{stats.spending.toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
                    </div>
                    <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm">
                      <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Net Balance</p>
                      <p className={`text-2xl font-bold ${stats.net >= 0 ? 'text-blue-600' : 'text-orange-600'}`}>
                        {stats.net >= 0 ? '+' : ''}{stats.net.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </p>
                    </div>
                  </div>

                  {/* Charts Section */}
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                    <div className="md:col-span-12 bg-white p-6 rounded-2xl border border-gray-200 shadow-sm">
                      <div className="flex items-center justify-between mb-6">
                        <div className="flex items-center gap-2">
                          <PieChartIcon className="w-5 h-5 text-blue-600" />
                          <h3 className="font-semibold text-gray-900">Spending by Category</h3>
                        </div>
                        <div className="flex items-center gap-2 text-xs text-gray-400">
                          <TrendingDown className="w-3 h-3" />
                          <span>Based on {stats.count} transactions</span>
                        </div>
                      </div>
                      
                      <div className="h-[300px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={stats.categoryData}
                              cx="50%"
                              cy="50%"
                              innerRadius={60}
                              outerRadius={100}
                              paddingAngle={5}
                              dataKey="value"
                            >
                              {stats.categoryData.map((entry, index) => (
                                <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                              ))}
                            </Pie>
                            <Tooltip 
                              formatter={(value: number) => `$${value.toLocaleString(undefined, { minimumFractionDigits: 2 })}`}
                              contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                            />
                            <Legend verticalAlign="middle" align="right" layout="vertical" />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden min-h-[500px] flex flex-col">
              <div className="p-6 border-b border-gray-100 flex items-center justify-between bg-white sticky top-0 z-[5]">
                <div className="flex items-center gap-3">
                  <h2 className="text-lg font-semibold">Transactions</h2>
                </div>
                {transactions.length > 0 && (
                  <button
                    onClick={downloadCSV}
                    className="flex items-center gap-2 text-sm font-medium text-blue-600 hover:bg-blue-50 px-3 py-2 rounded-lg transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    Download CSV
                  </button>
                )}
              </div>

              <div className="flex-1 overflow-auto">
                {transactions.length > 0 ? (
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-gray-50 sticky top-0 z-[4]">
                      <tr>
                        <th className="px-6 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider border-b border-gray-100">Date</th>
                        <th className="px-6 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider border-b border-gray-100">Description</th>
                        <th className="px-6 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider border-b border-gray-100 text-right">Amount</th>
                        <th className="px-6 py-3 text-xs font-bold text-gray-400 uppercase tracking-wider border-b border-gray-100">Category</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      <AnimatePresence mode="popLayout">
                        {transactions.map((t, i) => (
                          <motion.tr 
                            key={i}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ delay: i * 0.03 }}
                            className="hover:bg-blue-50/30 transition-colors group"
                          >
                            <td className="px-6 py-4 text-sm font-mono text-gray-500">{t.date}</td>
                            <td className="px-6 py-4">
                              <div className="text-sm font-medium text-gray-900">{t.description}</div>
                              {t.notes && <div className="text-xs text-gray-400 mt-0.5">{t.notes}</div>}
                            </td>
                            <td className={`px-6 py-4 text-sm font-bold text-right ${t.amount >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                              {t.amount >= 0 ? '+' : ''}{t.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                            </td>
                            <td className="px-6 py-4">
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-700 group-hover:bg-blue-100 group-hover:text-blue-700 transition-colors">
                                {t.category}
                              </span>
                            </td>
                          </motion.tr>
                        ))}
                      </AnimatePresence>
                    </tbody>
                  </table>
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-center p-12 space-y-4">
                    {isExtracting ? (
                      <div className="space-y-8 flex flex-col items-center w-full max-w-md mx-auto">
                        <div className="relative">
                          <div className="w-20 h-20 border-4 border-blue-100 border-t-blue-600 rounded-full animate-spin"></div>
                          <FileJson className="w-8 h-8 text-blue-600 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />
                        </div>
                        
                        <div className="space-y-4 w-full text-center">
                          <div className="space-y-1">
                            <p className="text-lg font-semibold text-gray-900">Processing Statements</p>
                            <p className="text-sm text-gray-500">
                              File {processedCount + 1} of {files.length}
                            </p>
                          </div>

                          {/* Progress Bar */}
                          <div className="w-full bg-gray-100 h-2 rounded-full overflow-hidden">
                            <motion.div 
                              className="bg-blue-600 h-full"
                              initial={{ width: 0 }}
                              animate={{ width: `${((processedCount) / files.length) * 100}%` }}
                              transition={{ duration: 0.5 }}
                            />
                          </div>

                          <div className="grid grid-cols-3 gap-4 pt-2">
                            <div className="bg-gray-50 p-3 rounded-xl border border-gray-100">
                              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">Total</p>
                              <p className="text-lg font-bold text-gray-700">{files.length}</p>
                            </div>
                            <div className="bg-green-50 p-3 rounded-xl border border-green-100">
                              <p className="text-[10px] font-bold text-green-400 uppercase tracking-wider mb-1">Done</p>
                              <p className="text-lg font-bold text-green-700">{processedCount}</p>
                            </div>
                            <div className="bg-blue-50 p-3 rounded-xl border border-blue-100">
                              <p className="text-[10px] font-bold text-blue-400 uppercase tracking-wider mb-1">Pending</p>
                              <p className="text-lg font-bold text-blue-700">{files.length - processedCount}</p>
                            </div>
                          </div>

                          {currentFileName && (
                            <div className="flex items-center justify-center gap-2 text-xs text-gray-400 bg-gray-50 py-2 px-4 rounded-full border border-gray-100">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span className="truncate max-w-[200px]">Analyzing: {currentFileName}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="w-20 h-20 bg-gray-50 rounded-full flex items-center justify-center text-gray-300">
                          <TableIcon className="w-10 h-10" />
                        </div>
                        <div className="space-y-2">
                          <p className="text-lg font-medium text-gray-900">No transactions to display</p>
                          <p className="text-sm text-gray-500 max-w-xs mx-auto">Upload a bank statement and click extract to see your transaction history here.</p>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="max-w-6xl mx-auto px-4 py-12 border-t border-gray-200 mt-12">
        <div className="flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-2 opacity-50">
            <FileText className="w-4 h-4" />
            <span className="text-xs font-bold uppercase tracking-widest">StatementLens OCR</span>
          </div>
          <p className="text-xs text-gray-400">
            Privacy Note: Your documents are processed securely by Google Gemini AI and are not stored on our servers.
          </p>
        </div>
      </footer>
    </div>
  );
}
