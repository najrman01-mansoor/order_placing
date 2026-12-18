import React from 'react';
import { Trash2 } from 'lucide-react';
import { LotItem, LotUnit, ProductItem } from '../types';
import { formatAutoTimeInput, normalizeTimeOnBlur } from '../lib/utils';

interface LotEditorRowProps {
  lot: LotItem;
  index: number;
  products: ProductItem[];
  canRemove: boolean;
  onChange: (index: number, updated: LotItem) => void;
  onRemove: (index: number) => void;
}

export const LotEditorRow: React.FC<LotEditorRowProps> = ({
  lot,
  index,
  products,
  canRemove,
  onChange,
  onRemove,
}) => {
  const activeProducts = products.filter((p) => p.active);
  const productOptions =
    lot.product && !activeProducts.some((p) => p.name === lot.product)
      ? [{ productId: 'legacy', name: lot.product, code: '', isotope: '', defaultUnit: lot.unit, active: true }, ...activeProducts]
      : activeProducts;

  const handleTimeChange = (raw: string) => {
    const formatted = formatAutoTimeInput(raw);
    onChange(index, { ...lot, calibrationTime: formatted });
  };

  const handleTimeBlur = () => {
    const normalized = normalizeTimeOnBlur(lot.calibrationTime);
    if (normalized !== lot.calibrationTime) {
      onChange(index, { ...lot, calibrationTime: normalized });
    }
  };

  return (
    <div className="bg-white border border-neutral-200 rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex items-center justify-between gap-3 border-b border-neutral-100 pb-3">
        <h3 className="font-display text-base font-bold text-[#222222]">
          LOT {lot.lotNumber}
        </h3>
        {canRemove && (
          <button
            type="button"
            onClick={() => onRemove(index)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B91C1C] hover:text-red-800 px-2.5 py-1.5 rounded-md hover:bg-red-50 transition-colors min-h-[36px]"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Remove Lot {lot.lotNumber}</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* 1. Order Quantity */}
        <div>
          <label className="block text-xs font-semibold text-[#222222] mb-1.5">
            Order Quantity *
          </label>
          <input
            type="number"
            min="0.01"
            step="any"
            required
            value={lot.quantity > 0 ? lot.quantity : ''}
            onChange={(e) => {
              const val = e.target.value === '' ? 0 : Number(e.target.value);
              onChange(index, { ...lot, quantity: val });
            }}
            placeholder="e.g., 100"
            className="w-full px-3.5 py-2.5 border border-neutral-300 rounded-lg text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#E31E24] focus:border-[#E31E24] min-h-[44px]"
          />
        </div>

        {/* 2. Unit */}
        <div>
          <label className="block text-xs font-semibold text-[#222222] mb-1.5">
            Unit *
          </label>
          <select
            value={lot.unit}
            onChange={(e) => onChange(index, { ...lot, unit: e.target.value as LotUnit })}
            className="w-full px-3.5 py-2.5 border border-neutral-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#E31E24] focus:border-[#E31E24] min-h-[44px]"
          >
            <option value="mCi">mCi</option>
            <option value="Dose">Dose</option>
          </select>
        </div>

        {/* 3. Product */}
        <div>
          <label className="block text-xs font-semibold text-[#222222] mb-1.5">
            Product *
          </label>
          <select
            value={lot.product}
            required
            onChange={(e) => {
              const chosen = productOptions.find((p) => p.name === e.target.value);
              onChange(index, {
                ...lot,
                product: e.target.value,
                unit: chosen?.defaultUnit || lot.unit,
              });
            }}
            className="w-full px-3.5 py-2.5 border border-neutral-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#E31E24] focus:border-[#E31E24] min-h-[44px]"
          >
            <option value="">Select Product</option>
            {productOptions.map((prod) => (
              <option key={prod.productId + prod.name} value={prod.name}>
                {prod.name}
              </option>
            ))}
          </select>
        </div>

        {/* 4. Calibration Time */}
        <div>
          <label className="block text-xs font-semibold text-[#222222] mb-1.5">
            Calibration Time
          </label>
          <input
            type="text"
            inputMode="numeric"
            value={lot.calibrationTime}
            onChange={(e) => handleTimeChange(e.target.value)}
            onBlur={handleTimeBlur}
            placeholder="e.g. 1220 → 12:20"
            maxLength={5}
            className="w-full px-3.5 py-2.5 border border-neutral-300 rounded-lg text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#E31E24] focus:border-[#E31E24] min-h-[44px]"
          />
        </div>
      </div>
    </div>
  );
};
