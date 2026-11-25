import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:file_picker/file_picker.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/app_snackbar.dart';
import '../../../../localization.dart';
import '../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';
import '../../models/folder_config.dart';
import '../widgets/cash_amount_input_widget.dart';
import '../widgets/vat_rate_selector_widget.dart';
import 'cash_screen.dart';

class AddCashEntryScreen extends StatefulWidget {
  final UserModel user;
  final bool isIncome;
  final int? month; // 1-12
  final int? year;

  const AddCashEntryScreen({
    super.key,
    required this.user,
    required this.isIncome,
    this.month,
    this.year,
  });

  @override
  State<AddCashEntryScreen> createState() => _AddCashEntryScreenState();
}

class _AddCashEntryScreenState extends State<AddCashEntryScreen> {
  final _amountCtrl = TextEditingController();
  final _descCtrl = TextEditingController();
  DateTime _selectedDate = DateTime.now();
  bool _isGross = true;
  String _selectedVatRate = '19 %';
  int _selectedCategoryIndex = 0;
  XFile? _receiptFile;
  bool _saving = false;

  @override
  void dispose() {
    _amountCtrl.dispose();
    _descCtrl.dispose();
    super.dispose();
  }

  double _parseAmount(String raw) {
    var cleaned = raw.trim().replaceAll('€', '').replaceAll(' ', '');
    if (cleaned.contains(',')) {
      cleaned = cleaned.replaceAll('.', '').replaceAll(',', '.');
    }
    return double.tryParse(cleaned) ?? 0.0;
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';

    final incomeCategories = [
      {'title': isDe ? 'Tageslosung' : 'Daily takings', 'icon': Icons.receipt_long_rounded},
      {'title': isDe ? 'Bankabhebung' : 'Cash withdrawn from bank', 'icon': Icons.account_balance_rounded},
      {'title': isDe ? 'Privateinlage' : 'Private money put in', 'icon': Icons.person_rounded},
      {'title': isDe ? 'Weiß nicht / sonstiges' : 'Don\'t know / other income', 'icon': Icons.help_outline_rounded},
    ];

    final expenseCategories = [
      {'title': isDe ? 'Wareneinkauf' : 'Goods for resale', 'icon': Icons.inventory_2_rounded},
      {'title': isDe ? 'Kfz & Benzin' : 'Fuel & car', 'icon': Icons.local_gas_station_rounded},
      {'title': isDe ? 'Büromaterial' : 'Office supplies', 'icon': Icons.attachment_rounded},
      {'title': isDe ? 'Porto & Versand' : 'Postage & shipping', 'icon': Icons.mail_outline_rounded},
      {'title': isDe ? 'Bewirtungskosten' : 'Meal with business partners', 'icon': Icons.restaurant_rounded},
      {'title': isDe ? 'Reinigung' : 'Cleaning', 'icon': Icons.cleaning_services_rounded},
      {'title': isDe ? 'Reparaturen' : 'Repair', 'icon': Icons.build_rounded},
      {'title': isDe ? 'Reise & Hotel' : 'Travel & hotel', 'icon': Icons.luggage_rounded},
      {'title': isDe ? 'Bankeinzahlung' : 'Cash paid into bank', 'icon': Icons.account_balance_wallet_rounded},
      {'title': isDe ? 'Privatentnahme' : 'Private money taken out', 'icon': Icons.person_outline_rounded},
      {'title': isDe ? 'Weiß nicht / sonstiges' : 'Don\'t know / other', 'icon': Icons.help_outline_rounded},
    ];

    final categories = widget.isIncome ? incomeCategories : expenseCategories;
    if (_selectedCategoryIndex >= categories.length) {
      _selectedCategoryIndex = 0;
    }

    final currentCatTitle = categories[_selectedCategoryIndex]['title'] as String;
    bool isExcludedCategory = false;
    if (widget.isIncome) {
      isExcludedCategory = currentCatTitle == 'Cash withdrawn from bank' ||
          currentCatTitle == 'Bankabhebung' ||
          currentCatTitle == 'Private money put in' ||
          currentCatTitle == 'Privateinlage';
    } else {
      isExcludedCategory = currentCatTitle == 'Postage & shipping' ||
          currentCatTitle == 'Porto & Versand' ||
          currentCatTitle == 'Cash paid into bank' ||
          currentCatTitle == 'Bankeinzahlung' ||
          currentCatTitle == 'Private money taken out' ||
          currentCatTitle == 'Privatentnahme';
    }

    return Scaffold(
      backgroundColor: AppColors.background,
      body: SafeArea(
        child: Column(
          children: [
            // Header
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      widget.isIncome
                          ? (isDe ? 'Geld erhalten' : 'Money received')
                          : (isDe ? 'Geld ausgegeben' : 'Money spent'),
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 22,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                  ),
                  GestureDetector(
                    onTap: () => Navigator.pop(context),
                    child: Container(
                      padding: const EdgeInsets.all(6),
                      decoration: const BoxDecoration(
                        color: AppColors.surface,
                        shape: BoxShape.circle,
                      ),
                      child: const Icon(Icons.close_rounded, color: AppColors.textSecondary, size: 20),
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: ListView(
                physics: const BouncingScrollPhysics(),
                padding: const EdgeInsets.symmetric(horizontal: 16),
                children: [
                  // Show Gross/Net toggle for all categories EXCEPT the excluded ones
                  if (!isExcludedCategory) ...[
                    CashAmountInputWidget(
                      controller: _amountCtrl,
                      isGross: _isGross,
                      onGrossChanged: (v) => setState(() => _isGross = v),
                      isDe: isDe,
                    ),
                  ] else ...[
                    Text(
                      isDe ? 'Betrag (€)' : 'Amount (€)',
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 13,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: _amountCtrl,
                      keyboardType: const TextInputType.numberWithOptions(decimal: true),
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 22,
                        fontWeight: FontWeight.w900,
                      ),
                      decoration: InputDecoration(
                        hintText: '0,00 €',
                        hintStyle: TextStyle(
                          color: AppColors.textSecondary.withValues(alpha: 0.4),
                        ),
                        filled: true,
                        fillColor: AppColors.surface,
                        suffixText: '€',
                        suffixStyle: const TextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.w700,
                          color: AppColors.textPrimary,
                        ),
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(14),
                          borderSide: const BorderSide(color: AppColors.border),
                        ),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(14),
                          borderSide: const BorderSide(color: AppColors.border),
                        ),
                        focusedBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(14),
                          borderSide: const BorderSide(color: AppColors.primary),
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(height: 20),
                  Text(
                    isDe ? 'Datum' : 'Date',
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 8),
                  GestureDetector(
                    onTap: () async {
                      final picked = await showDatePicker(
                        context: context,
                        initialDate: _selectedDate,
                        firstDate: DateTime(2020),
                        lastDate: DateTime(2030),
                      );
                      if (picked != null) {
                        setState(() => _selectedDate = picked);
                      }
                    },
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: AppColors.border),
                      ),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            '${_selectedDate.month.toString().padLeft(2, '0')}/${_selectedDate.day.toString().padLeft(2, '0')}/${_selectedDate.year}',
                            style: const TextStyle(
                              color: AppColors.textPrimary,
                              fontSize: 14.5,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          const Icon(Icons.calendar_today_rounded, color: AppColors.textSecondary, size: 18),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 20),
                  Text(
                    isDe ? 'Wofür war es?' : 'What was it for?',
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 8),
                  GridView.builder(
                    shrinkWrap: true,
                    physics: const NeverScrollableScrollPhysics(),
                    gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                      crossAxisCount: 2,
                      mainAxisSpacing: 10,
                      crossAxisSpacing: 10,
                      childAspectRatio: 2.3,
                    ),
                    itemCount: categories.length,
                    itemBuilder: (c, idx) {
                      final cat = categories[idx];
                      final isSelected = _selectedCategoryIndex == idx;
                      return GestureDetector(
                        onTap: () => setState(() => _selectedCategoryIndex = idx),
                        child: Container(
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: isSelected ? AppColors.primaryLight : AppColors.surface,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(
                              color: isSelected ? AppColors.primary : AppColors.border,
                              width: isSelected ? 1.5 : 1,
                            ),
                          ),
                          child: Row(
                            children: [
                              Icon(
                                cat['icon'] as IconData,
                                color: isSelected ? AppColors.primary : AppColors.textSecondary,
                                size: 20,
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Text(
                                  cat['title'] as String,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    color: isSelected ? AppColors.primary : AppColors.textPrimary,
                                    fontSize: 12,
                                    fontWeight: isSelected ? FontWeight.w800 : FontWeight.w600,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
                  const SizedBox(height: 8),
                  Text(
                    isDe
                        ? 'Nichts Passendes dabei? Wählen Sie „Weiß nicht“ und beschreiben Sie es unten in Ihren eigenen Worten. Ihre Steuerkanzlei ordnet es zu.'
                        : 'Nothing fits or not sure? Choose “Don\'t know” and describe it below in your own words. Your tax office will assign it.',
                    style: const TextStyle(
                      color: AppColors.textSecondary,
                      fontSize: 11.5,
                      height: 1.35,
                    ),
                  ),
                  // If not excluded category, show VAT rate selector and breakdown
                  if (!isExcludedCategory) ...[
                    const SizedBox(height: 20),
                    VatRateSelectorWidget(
                      selectedVatRate: _selectedVatRate,
                      onVatChanged: (v) => setState(() => _selectedVatRate = v),
                      amount: _parseAmount(_amountCtrl.text),
                      isGross: _isGross,
                      isDe: isDe,
                    ),
                  ],
                  const SizedBox(height: 20),
                  Text(
                    isDe ? 'Kurzbeschreibung' : 'Short description',
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _descCtrl,
                    style: const TextStyle(color: AppColors.textPrimary),
                    decoration: InputDecoration(
                      hintText: isDe ? 'z. B. Tageslosung laut Z-Bon' : 'e.g. daily takings per Z report',
                      hintStyle: TextStyle(color: AppColors.textSecondary.withValues(alpha: 0.4)),
                      filled: true,
                      fillColor: AppColors.surface,
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: AppColors.border)),
                      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: AppColors.border)),
                      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: AppColors.primary)),
                    ),
                  ),
                  const SizedBox(height: 20),
                  Text(
                    isDe ? 'Beleg' : 'Receipt',
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: _SourceBtn(
                          icon: Icons.photo_camera_rounded,
                          label: isDe ? 'Kamera' : 'Camera',
                          onTap: () async {
                            final picker = ImagePicker();
                            final photo = await picker.pickImage(source: ImageSource.camera, imageQuality: 85);
                            if (photo != null) setState(() => _receiptFile = photo);
                          },
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: _SourceBtn(
                          icon: Icons.photo_library_rounded,
                          label: isDe ? 'Galerie' : 'Gallery',
                          onTap: () async {
                            final picker = ImagePicker();
                            final photo = await picker.pickImage(source: ImageSource.gallery, imageQuality: 85);
                            if (photo != null) setState(() => _receiptFile = photo);
                          },
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: _SourceBtn(
                          icon: Icons.description_rounded,
                          label: isDe ? 'Datei / PDF' : 'File / PDF',
                          onTap: () async {
                            final res = await FilePicker.platform.pickFiles(
                              type: FileType.custom,
                              allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png'],
                              withData: true,
                            );
                            if (res != null && res.files.isNotEmpty) {
                              final pf = res.files.first;
                              if (pf.path != null && pf.path!.isNotEmpty) {
                                setState(() => _receiptFile = XFile(pf.path!, name: pf.name));
                              } else if (pf.bytes != null) {
                                setState(() => _receiptFile = XFile.fromData(pf.bytes!, name: pf.name));
                              }
                            }
                          },
                        ),
                      ),
                    ],
                  ),
                  if (_receiptFile != null) ...[
                    const SizedBox(height: 8),
                    Text(
                      isDe ? 'Beleg ausgewählt: ${_receiptFile!.name}' : 'Receipt selected: ${_receiptFile!.name}',
                      style: const TextStyle(color: AppColors.success, fontSize: 12, fontWeight: FontWeight.w600),
                    ),
                  ],
                ],
              ),
            ),
            // Bottom CTA
            Container(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
              decoration: const BoxDecoration(
                color: AppColors.background,
                border: Border(top: BorderSide(color: AppColors.borderLight)),
              ),
              child: SizedBox(
                height: 52,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF10B981),
                    foregroundColor: Colors.white,
                    elevation: 0,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                  ),
                  onPressed: _saving
                      ? null
                      : () async {
                          final amt = _parseAmount(_amountCtrl.text);
                          if (amt <= 0) {
                            AppSnackbar.warning(
                              context,
                              isDe ? 'Bitte einen gültigen Betrag eingeben.' : 'Please enter a valid amount.',
                            );
                            return;
                          }

                          final catTitle = categories[_selectedCategoryIndex]['title'] as String;
                          final desc = _descCtrl.text.trim();
                          final vatRate = !isExcludedCategory ? _selectedVatRate : null;
                          final vatInfo = (!isExcludedCategory && !widget.isIncome) ? ' [VAT: $_selectedVatRate]' : '';
                          final title = desc.isNotEmpty ? '$catTitle$vatInfo: $desc' : '$catTitle$vatInfo';
                          final targetMonth = widget.month ?? _selectedDate.month;
                          final targetYear = widget.year ?? _selectedDate.year;

                          setState(() => _saving = true);

                          String? uploadedDocId;
                          String? uploadedFilename = _receiptFile?.name;
                          if (_receiptFile != null) {
                            try {
                              final bytes = await _receiptFile!.readAsBytes();
                              final mm = targetMonth.toString().padLeft(2, '0');
                              final docRes = await ApiService.uploadDocument(
                                filename: '${targetYear}-${mm}_Kasse_${_receiptFile!.name}',
                                category: FolderConfig.financialAccounting.categoryKey,
                                clientId: widget.user.id,
                                bytes: bytes,
                                notes: title,
                                subTypes: const ['Kassebelege'],
                                year: targetYear,
                                month: targetMonth,
                              );
                              if (docRes['success'] == true && docRes['document'] != null) {
                                uploadedDocId = docRes['document'].id?.toString();
                              }
                            } catch (_) {}
                          }

                          final apiRes = await ApiService.createCashEntry(
                            clientId: widget.user.id,
                            title: title,
                            amount: amt,
                            isIncome: widget.isIncome,
                            category: catTitle,
                            description: desc,
                            isGross: _isGross,
                            vatRate: vatRate,
                            entryDate: _selectedDate,
                            month: targetMonth,
                            year: targetYear,
                            receiptDocumentId: uploadedDocId,
                            receiptFilename: uploadedFilename,
                          );

                          if (!mounted) return;
                          setState(() => _saving = false);

                          if (apiRes['success'] == true && apiRes['entry'] is Map<String, dynamic>) {
                            AppSnackbar.success(
                              context,
                              isDe ? 'Eintrag gespeichert' : 'Cash entry saved',
                            );
                            Navigator.pop(
                              context,
                              CashEntry.fromJson(apiRes['entry'] as Map<String, dynamic>),
                            );
                            return;
                          }

                          // If server route is not deployed yet (404) or offline, still add entry dynamically in UI
                          Navigator.pop(
                            context,
                            CashEntry(
                              title: title,
                              amount: amt,
                              isIncome: widget.isIncome,
                              createdAt: _selectedDate,
                              category: catTitle,
                              description: desc.isEmpty ? null : desc,
                              isGross: _isGross,
                              vatRate: vatRate,
                              receiptFilename: uploadedFilename,
                            ),
                          );
                        },
                  child: _saving
                      ? const SizedBox(
                          width: 22,
                          height: 22,
                          child: CircularProgressIndicator(
                            strokeWidth: 2.3,
                            color: Colors.white,
                          ),
                        )
                      : Text(

                          isDe ? 'Eintrag hinzufügen' : 'Add entry',
                          style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800),
                        ),
                ),
              ),
            ),
            ],
          ),
        ),
      );
      },
    );
  }
}

class _SourceBtn extends StatelessWidget {
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  const _SourceBtn({required this.icon, required this.label, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.surface,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 12),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: AppColors.border),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, color: AppColors.primary, size: 22),
              const SizedBox(height: 4),
              Text(
                label,
                style: const TextStyle(
                  color: AppColors.primary,
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
