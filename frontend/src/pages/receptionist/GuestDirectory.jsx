import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, Users, ChevronRight, Phone, ShieldCheck, ChevronLeft, X } from 'lucide-react';
import { format } from 'date-fns';
import { apiCache } from '../../utils/apiCache';

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';

const GuestDirectory = () => {
  const [searchParams] = useSearchParams();
  const initialQ = searchParams.get('search') || '';
  const [guests, setGuests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(initialQ);
  const [debouncedSearch, setDebouncedSearch] = useState(initialQ);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ pages: 1, total: 0 });

  useEffect(() => {
    const q = searchParams.get('search') || '';
    if (q && q !== search) {
      setSearch(q);
      setDebouncedSearch(q);
      setPage(1);
    }
  }, [searchParams]);

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 500);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    fetchGuests();
  }, [debouncedSearch, page]);

  const fetchGuests = async () => {
    const cacheKey = `guest_dir_${debouncedSearch}_${page}`;
    const cached = apiCache.get(cacheKey);
    if (cached) {
      setGuests(cached.guests);
      setPagination(cached.pagination);
      setLoading(false);
    } else if (guests.length === 0) {
      setLoading(true);
    }
    try {
      const res = await axios.get(`${API}/api/guests?search=${encodeURIComponent(debouncedSearch)}&page=${page}&limit=12`);
      const nextGuests = res.data.data || [];
      const nextPagination = res.data.pagination || { pages: 1, total: 0 };
      apiCache.set(cacheKey, { guests: nextGuests, pagination: nextPagination });
      setGuests(nextGuests);
      setPagination(nextPagination);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full mx-auto space-y-5 animate-in fade-in duration-300">
      {/* Executive Header Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/90 px-4 py-3.5 sm:px-5 sm:py-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)] flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-lg sm:text-xl font-black text-slate-950 tracking-tight flex items-center gap-2">
              <Users size={20} className="text-indigo-600 shrink-0" />
              <span>Guest Directory &amp; History</span>
            </h1>
            {pagination?.total > 0 && (
              <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold tabular-nums">
                {pagination.total} Guests
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Search past guests, view verified IDs, stay logs, and lifetime folios
          </p>
        </div>

        <div className="w-full sm:w-80">
          <div className="relative">
            <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search name, mobile, or ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-slate-900 transition-all"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-900 cursor-pointer"
                title="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] overflow-hidden">
        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center gap-2 text-xs font-bold text-slate-400">
            <span className="w-8 h-8 border-[3px] border-slate-900 border-t-transparent rounded-full animate-spin" />
            <span>Loading guest directory...</span>
          </div>
        ) : guests.length === 0 ? (
          <div className="p-12 text-center">
            <div className="w-14 h-14 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
              <Users size={26} />
            </div>
            <h3 className="text-base font-black text-slate-900">No guests found</h3>
            <p className="text-xs text-slate-500 mt-1 font-medium">Try adjusting your search criteria</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200/80">
                  <th className="px-5 py-3.5 text-[11px] font-black text-slate-500 uppercase tracking-wider">Guest</th>
                  <th className="px-5 py-3.5 text-[11px] font-black text-slate-500 uppercase tracking-wider hidden sm:table-cell">Contact</th>
                  <th className="px-5 py-3.5 text-[11px] font-black text-slate-500 uppercase tracking-wider hidden md:table-cell">ID Proof</th>
                  <th className="px-5 py-3.5 text-[11px] font-black text-slate-500 uppercase tracking-wider hidden lg:table-cell">Added On</th>
                  <th className="px-5 py-3.5 text-right text-[11px] font-black text-slate-500 uppercase tracking-wider">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {guests.map(guest => (
                  <tr key={guest._id} className="hover:bg-slate-50/80 transition-colors group">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-b from-slate-800 to-slate-950 text-white flex items-center justify-center shrink-0 font-black text-sm shadow-xs">
                          {(guest.fullName?.charAt(0) || '?').toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Link
                              to={`/guests/${guest._id}`}
                              className="font-black text-slate-950 text-sm group-hover:text-indigo-700 transition-colors truncate"
                            >
                              {guest.fullName}
                            </Link>
                            {(guest.isForeignGuest || guest.passportNumber) && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200/80">
                                🌍 {guest.nationality || 'Foreign'}
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-slate-500 mt-0.5 sm:hidden font-mono">
                            {guest.mobileNumber || 'No Mobile'}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 hidden sm:table-cell">
                      {guest.mobileNumber ? (
                        <a
                          href={`tel:${guest.mobileNumber}`}
                          className="inline-flex items-center gap-1.5 text-xs font-bold font-mono text-slate-700 hover:text-indigo-700 bg-slate-100/80 hover:bg-indigo-50 px-2.5 py-1 rounded-lg transition-colors"
                          title={`Call ${guest.fullName}`}
                        >
                          <Phone size={12} className="text-emerald-600 shrink-0" />
                          <span>{guest.mobileNumber}</span>
                        </a>
                      ) : (
                        <span className="text-xs font-medium text-slate-400">Not provided</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 hidden md:table-cell">
                      {guest.idProofNumber ? (
                        <div className="inline-flex flex-col gap-0.5">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">{guest.idProofType || 'ID'}</span>
                          <span className="text-xs font-bold font-mono text-slate-800 inline-flex items-center gap-1.5">
                            <ShieldCheck size={13} className="text-emerald-600 shrink-0" />
                            <span>{guest.idProofNumber}</span>
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs font-medium text-slate-400">Not provided</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 hidden lg:table-cell">
                      <span className="text-xs font-bold text-slate-600 tabular-nums">
                        {format(new Date(guest.createdAt), 'dd MMM yyyy')}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <Link
                        to={`/guests/${guest._id}`}
                        className="inline-flex items-center gap-1 bg-white hover:bg-slate-900 border border-slate-200 hover:border-slate-900 text-slate-800 hover:text-white px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shadow-2xs whitespace-nowrap"
                      >
                        <span>View History</span>
                        <ChevronRight size={13} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        
        {/* Pagination */}
        {!loading && pagination.pages > 1 && (
          <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between">
            <p className="text-xs font-bold text-slate-500 tabular-nums">
              Page {page} of {pagination.pages}
            </p>
            <div className="flex gap-1.5">
              <button 
                disabled={page === 1}
                onClick={() => setPage(p => p - 1)}
                className="p-2 bg-white border border-slate-200 rounded-xl hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <ChevronLeft size={15} />
              </button>
              <button 
                disabled={page === pagination.pages}
                onClick={() => setPage(p => p + 1)}
                className="p-2 bg-white border border-slate-200 rounded-xl hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default GuestDirectory;
