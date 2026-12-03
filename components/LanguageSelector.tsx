import React, { useState, useMemo } from 'react';
import { SUPPORTED_LANGUAGES } from '../constants';
import { Language } from '../types';
import { Search, Globe, Check, Sparkles, X } from 'lucide-react';

interface LanguageSelectorProps {
  selectedLanguage: Language;
  onSelect: (lang: Language) => void;
  disabled: boolean;
  isOpen: boolean;
  onClose: () => void;
}

const REGIONS = ['All', 'Popular', 'Europe', 'Asia & Pacific', 'Americas', 'Middle East', 'Africa'] as const;

export const LanguageSelector: React.FC<LanguageSelectorProps> = ({
  selectedLanguage,
  onSelect,
  disabled,
  isOpen,
  onClose,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRegion, setSelectedRegion] = useState<typeof REGIONS[number]>('All');

  const filteredLanguages = useMemo(() => {
    return SUPPORTED_LANGUAGES.filter((lang) => {
      const matchesSearch =
        lang.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (lang.nativeName && lang.nativeName.toLowerCase().includes(searchQuery.toLowerCase())) ||
        lang.code.toLowerCase().includes(searchQuery.toLowerCase());

      if (!matchesSearch) return false;

      if (selectedRegion === 'All') return true;
      if (selectedRegion === 'Popular') return lang.popular;
      return lang.region === selectedRegion;
    });
  }, [searchQuery, selectedRegion]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div 
        className="glass border border-white/10 rounded-3xl w-full max-w-2xl max-h-[85vh] flex flex-col shadow-2xl shadow-blue-900/30 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-6 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-500/20 text-blue-400 flex items-center justify-center">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                Select Output Language
                <span className="text-xs px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 font-medium">
                  {SUPPORTED_LANGUAGES.length} World Languages
                </span>
              </h2>
              <p className="text-xs text-gray-400">
                Automatic real-time translation and spoken audio in native cadence
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search Bar & Region Tabs */}
        <div className="p-4 border-b border-white/5 space-y-3 bg-black/20">
          <div className="relative">
            <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by language, script, or country (e.g. Spanish, 日本語, Arabic)..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              autoFocus
              className="w-full bg-white/5 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-all"
            />
            {searchQuery && (
              <button 
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 hover:text-white"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 custom-scrollbar text-xs">
            {REGIONS.map((region) => (
              <button
                key={region}
                onClick={() => setSelectedRegion(region)}
                className={`px-3 py-1.5 rounded-lg font-medium whitespace-nowrap transition-all ${
                  selectedRegion === region
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                    : 'bg-white/5 text-gray-400 hover:text-white hover:bg-white/10'
                }`}
              >
                {region === 'Popular' && <Sparkles className="w-3 h-3 inline mr-1 text-amber-300" />}
                {region}
              </button>
            ))}
          </div>
        </div>

        {/* Language Grid */}
        <div className="p-4 overflow-y-auto flex-1 custom-scrollbar grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
          {filteredLanguages.map((lang) => {
            const isSelected = selectedLanguage.code === lang.code;
            return (
              <button
                key={lang.code}
                disabled={disabled}
                onClick={() => {
                  onSelect(lang);
                  onClose();
                }}
                className={`flex items-center justify-between p-3 rounded-xl border text-left transition-all ${
                  isSelected
                    ? 'bg-blue-600/30 border-blue-500 text-white shadow-lg shadow-blue-500/10'
                    : 'bg-white/5 border-white/5 text-gray-300 hover:bg-white/10 hover:border-white/20'
                } disabled:opacity-50`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-2xl shrink-0" role="img" aria-label={lang.name}>
                    {lang.flag}
                  </span>
                  <div className="truncate">
                    <div className="text-sm font-semibold truncate text-white">
                      {lang.name}
                    </div>
                    {lang.nativeName && (
                      <div className="text-xs text-gray-400 truncate font-normal">
                        {lang.nativeName}
                      </div>
                    )}
                  </div>
                </div>

                {isSelected && (
                  <Check className="w-4 h-4 text-blue-400 shrink-0 ml-2" />
                )}
              </button>
            );
          })}

          {filteredLanguages.length === 0 && (
            <div className="col-span-full py-12 text-center text-gray-400 text-sm">
              <Globe className="w-8 h-8 mx-auto text-gray-600 mb-2" />
              No languages match &ldquo;{searchQuery}&rdquo; in this filter.
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-white/10 bg-black/40 flex items-center justify-between text-xs text-gray-400">
          <span>Active output: <strong className="text-white">{selectedLanguage.flag} {selectedLanguage.name}</strong></span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-white/10 text-white hover:bg-white/20 font-medium transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

export default LanguageSelector;
