import React, { useState, useEffect, useMemo } from 'react';
import { Modal } from '../common/Modal';
import { Input, Select } from '../common/Input';
import { Button } from '../common/Button';
import { useFinance } from '../../context/FinanceContext';
import { useToast } from '../../context/ToastContext';
import { ArrowUpRight, ArrowDownRight } from 'lucide-react';

export const AddTransactionModal = ({
  isOpen,
  onClose,
  initialType = 'Expense',
  editItem = null,
}) => {
  const { addTransaction, updateTransaction, categories = [], customers = [], vendors = [], currency } = useFinance();
  const { showToast } = useToast();

  const incomeCategories = useMemo(
    () =>
      categories
        .filter((c) => c.type === 'income')
        .map((c) => ({ value: c.id, label: c.name })),
    [categories]
  );

  const expenseCategories = useMemo(
    () =>
      categories
        .filter((c) => c.type === 'expense')
        .map((c) => ({ value: c.id, label: c.name })),
    [categories]
  );

  const [formData, setFormData] = useState({
    type: initialType,
    description: '',
    amount: '',
    categoryId: '',
    date: new Date().toISOString().split('T')[0],
    paymentMethod: 'Bank Transfer',
    reference: '',
    entityName: '',
    notes: '',
  });

  const [errors, setErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const activeType = editItem?.type || initialType;
    const catList = activeType === 'Income' ? incomeCategories : expenseCategories;
    const defaultCatId = catList[0]?.value || '';

    if (editItem) {
      setFormData({
        type: activeType,
        description: editItem.description || '',
        amount: editItem.amount?.toString() || '',
        categoryId: editItem.categoryId || defaultCatId,
        date: editItem.date || new Date().toISOString().split('T')[0],
        paymentMethod: editItem.paymentMethod || 'Bank Transfer',
        reference: editItem.reference || '',
        entityName: editItem.entityName || '',
        notes: (editItem.notes || '').replace(/^Counterparty:.*\n?/gim, '').trim(),
      });
    } else {
      setFormData({
        type: initialType,
        description: '',
        amount: '',
        categoryId: defaultCatId,
        date: new Date().toISOString().split('T')[0],
        paymentMethod: 'Bank Transfer',
        reference: '',
        entityName: '',
        notes: '',
      });
    }
    setErrors({});
  }, [isOpen, editItem, initialType, incomeCategories, expenseCategories]);

  const paymentMethods = [
    { value: 'Bank Transfer', label: 'Bank Transfer (NEFT/RTGS)' },
    { value: 'Corporate Card', label: 'Corporate Credit Card' },
    { value: 'UPI', label: 'UPI Instant' },
    { value: 'Stripe', label: 'Stripe Corporate' },
    { value: 'Wire Transfer', label: 'International Wire Transfer' },
    { value: 'Cash', label: 'Petty Cash' },
  ];

  const activeCategoryOptions =
    formData.type === 'Income' ? incomeCategories : expenseCategories;

  const validate = () => {
    const newErrors = {};
    if (!formData.description.trim()) newErrors.description = 'Description is required';
    if (!formData.amount || Number(formData.amount) <= 0) newErrors.amount = 'Valid amount is required';
    if (!formData.date) newErrors.date = 'Date is required';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validate() || isSubmitting) return;

    setIsSubmitting(true);
    try {
      if (editItem) {
        await updateTransaction(editItem.id, {
          ...formData,
          amount: parseFloat(formData.amount),
        });
        showToast({
          title: 'Transaction Updated',
          message: `Successfully modified ${formData.description}`,
          type: 'success',
        });
      } else {
        await addTransaction({
          ...formData,
          amount: parseFloat(formData.amount),
        });
        showToast({
          title: 'Transaction Recorded',
          message: `Added ${formData.type.toLowerCase()} of ${currency === 'INR' ? '₹' : '$'}${formData.amount}`,
          type: 'success',
        });
      }
      onClose();
    } catch (err) {
      showToast({
        title: 'Transaction Error',
        message: err?.message || 'Unable to save transaction.',
        type: 'error',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const counterpartyList = formData.type === 'Income' ? customers : vendors;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={editItem ? 'Edit Transaction' : 'Record New Transaction'}
      subtitle="Enter financial transaction details to maintain accurate ledger balancing"
      maxWidth="max-w-xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="add-transaction-form"
            variant={formData.type === 'Income' ? 'success' : 'primary'}
            isLoading={isSubmitting}
          >
            {editItem ? 'Save Changes' : `Confirm ${formData.type}`}
          </Button>
        </>
      }
    >
      <form id="add-transaction-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3 p-1 rounded-xl glass-subtle">
          <button
            type="button"
            disabled={Boolean(editItem)}
            onClick={() =>
              setFormData((prev) => ({
                ...prev,
                type: 'Income',
                categoryId: incomeCategories[0]?.value || '',
              }))
            }
            className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-all ${
              formData.type === 'Income'
                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ArrowUpRight className="w-4 h-4" />
            <span>Income (Credit)</span>
          </button>
          <button
            type="button"
            disabled={Boolean(editItem)}
            onClick={() =>
              setFormData((prev) => ({
                ...prev,
                type: 'Expense',
                categoryId: expenseCategories[0]?.value || '',
              }))
            }
            className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-all ${
              formData.type === 'Expense'
                ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ArrowDownRight className="w-4 h-4" />
            <span>Expense (Debit)</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <Input
              label="Description / Purpose"
              placeholder="Enter transaction description"
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              error={errors.description}
              required
            />
          </div>
          <div>
            <Input
              label="Amount"
              type="number"
              step="any"
              placeholder="0.00"
              prefix={currency === 'INR' ? '₹' : '$'}
              value={formData.amount}
              onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
              error={errors.amount}
              required
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Select
            label="Category"
            value={formData.categoryId}
            onChange={(e) => setFormData({ ...formData, categoryId: e.target.value })}
            options={
              activeCategoryOptions.length > 0
                ? activeCategoryOptions
                : [{ value: '', label: 'Uncategorized' }]
            }
            error={errors.category}
          />
          <Select
            label="Payment Method"
            value={formData.paymentMethod}
            onChange={(e) => setFormData({ ...formData, paymentMethod: e.target.value })}
            options={paymentMethods}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Transaction Date"
            type="date"
            value={formData.date}
            onChange={(e) => setFormData({ ...formData, date: e.target.value })}
            error={errors.date}
            required
          />
          <Input
            label="Reference # / Transaction ID"
            placeholder="Optional reference ID"
            value={formData.reference}
            onChange={(e) => setFormData({ ...formData, reference: e.target.value })}
          />
        </div>

        <div>
          <Input
            label={formData.type === 'Income' ? 'Client / Payer Entity' : 'Vendor / Payee Entity'}
            list="tx-entity-suggestions"
            placeholder="Optional counterparty name"
            value={formData.entityName}
            onChange={(e) => setFormData({ ...formData, entityName: e.target.value })}
          />
          <datalist id="tx-entity-suggestions">
            {counterpartyList.map((entity) => (
              <option key={entity.id} value={entity.name} />
            ))}
          </datalist>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-400 uppercase tracking-wider mb-1.5">
            Internal Ledger Notes (Optional)
          </label>
          <textarea
            rows="2"
            value={formData.notes}
            onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
            placeholder="Add reconciliation notes or details..."
            className="w-full glass-input rounded-xl px-3.5 py-2.5 text-sm resize-none"
          />
        </div>
      </form>
    </Modal>
  );
};
