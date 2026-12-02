import React, { useState, useEffect, useMemo } from 'react';
import { Modal } from '../common/Modal';
import { Input, Select } from '../common/Input';
import { Button } from '../common/Button';
import { useFinance } from '../../context/FinanceContext';
import { useToast } from '../../context/ToastContext';
import { TrendingUp, DollarSign } from 'lucide-react';

export const AddIncomeModal = ({ isOpen, onClose, editItem = null }) => {
  const { addTransaction, updateTransaction, categories = [], customers = [], currency } = useFinance();
  const { showToast } = useToast();

  const incomeCategories = useMemo(
    () =>
      categories
        .filter((c) => c.type === 'income')
        .map((c) => ({ value: c.id, label: c.name })),
    [categories]
  );

  const [formData, setFormData] = useState({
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
    const defaultCatId = incomeCategories[0]?.value || '';
    if (editItem) {
      setFormData({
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
  }, [isOpen, editItem, incomeCategories]);

  const validate = () => {
    const newErrors = {};
    if (!formData.description.trim()) {
      newErrors.description = 'Income source description is required';
    }
    const parsedAmount = parseFloat(formData.amount);
    if (!formData.amount || isNaN(parsedAmount) || parsedAmount <= 0) {
      newErrors.amount = 'Please enter a valid amount greater than 0';
    }
    if (!formData.date) {
      newErrors.date = 'Transaction date is required';
    }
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
          type: 'Income',
          amount: parseFloat(formData.amount),
        });
        showToast({
          title: 'Income Updated',
          message: `Updated income entry to ${currency === 'INR' ? '₹' : '$'}${formData.amount}`,
          type: 'success',
        });
      } else {
        await addTransaction({
          ...formData,
          type: 'Income',
          amount: parseFloat(formData.amount),
        });
        showToast({
          title: 'Income Recorded',
          message: `Recorded inflow of ${currency === 'INR' ? '₹' : '$'}${formData.amount} (${formData.description})`,
          type: 'success',
        });
      }
      onClose();
    } catch (err) {
      console.error('Failed to save income:', err);
      showToast({
        title: 'Error Saving Income',
        message: err?.message || 'Server rejected income entry.',
        type: 'error',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const paymentMethods = [
    { value: 'Bank Transfer', label: 'Bank Transfer / NEFT / RTGS' },
    { value: 'Card', label: 'Corporate Credit Card / Stripe' },
    { value: 'UPI', label: 'UPI / Direct Instant Settlement' },
    { value: 'Cash', label: 'Cash Receipt' },
    { value: 'Other', label: 'Wire / Escrow Account' },
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={editItem ? 'Edit Income Record' : 'Record New Income Entry'}
      subtitle="Record verified revenue inflows, client retainers, SaaS licenses, and treasury returns"
      size="xl"
      footer={
        <div className="flex items-center justify-end gap-3 w-full">
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="add-income-form"
            variant="success"
            icon={TrendingUp}
            loading={isSubmitting}
          >
            {editItem ? 'Save Income Changes' : 'Record Income'}
          </Button>
        </div>
      }
    >
      <form id="add-income-form" onSubmit={handleSubmit} className="space-y-4">
        <Input
          label="Income Source / Description"
          required
          placeholder="Enter income description"
          value={formData.description}
          onChange={(e) => setFormData({ ...formData, description: e.target.value })}
          error={errors.description}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label={`Inflow Amount (${currency})`}
            type="number"
            step="0.01"
            min="0"
            required
            placeholder="0.00"
            icon={DollarSign}
            value={formData.amount}
            onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
            error={errors.amount}
          />

          <Input
            label="Date of Receipt"
            type="date"
            required
            value={formData.date}
            onChange={(e) => setFormData({ ...formData, date: e.target.value })}
            error={errors.date}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Select
            label="Income Category"
            options={
              incomeCategories.length > 0
                ? incomeCategories
                : [{ value: '', label: 'Uncategorized' }]
            }
            value={formData.categoryId}
            onChange={(e) => setFormData({ ...formData, categoryId: e.target.value })}
          />

          <Select
            label="Deposit Channel"
            options={paymentMethods}
            value={formData.paymentMethod}
            onChange={(e) => setFormData({ ...formData, paymentMethod: e.target.value })}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Payer / Client Account
            </label>
            <input
              type="text"
              list="client-suggestions"
              placeholder="Optional client or payer name"
              value={formData.entityName}
              onChange={(e) => setFormData({ ...formData, entityName: e.target.value })}
              className="w-full h-[42px] px-3.5 py-2 rounded-xl glass-input text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-500 transition-colors"
            />
            <datalist id="client-suggestions">
              {customers?.map((c) => (
                <option key={c.id} value={c.name} />
              ))}
            </datalist>
          </div>

          <Input
            label="Reference / Cheque / UTR #"
            placeholder="Optional transaction reference"
            value={formData.reference}
            onChange={(e) => setFormData({ ...formData, reference: e.target.value })}
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Internal Accounting Notes (Optional)
          </label>
          <textarea
            rows={2}
            placeholder="Optional accounting or reconciliation notes..."
            value={formData.notes}
            onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
            className="w-full px-3.5 py-2 rounded-xl glass-input text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-500 transition-colors resize-none"
          />
        </div>
      </form>
    </Modal>
  );
};
