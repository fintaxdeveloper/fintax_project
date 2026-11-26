import 'dart:io';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import '../../../../core/l10n/translations.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/app_snackbar.dart';
import '../../../../models/document_item.dart';
import '../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';
import '../screens/cash_screen.dart';

class _CashCatOption {
  final String key;
  final String enLabel;
  final String deLabel;
  final String emoji;

  const _CashCatOption({
    required this.key,
    required this.enLabel,
    required this.deLabel,
    required this.emoji,
  });
}

const List<_CashCatOption> _incomeCatOptions = [
  _CashCatOption(
    key: 'Daily takings',
    enLabel: 'Daily takings',
    deLabel: 'Tageslosung',
    emoji: '🧾',
  ),
  _CashCatOption(
    key: 'Cash withdrawn from bank',
    enLabel: 'Cash withdrawn\nfrom bank',
    deLabel: 'Bankabhebung',
    emoji: '🏦',
  ),
  _CashCatOption(
    key: 'Private money put in',
    enLabel: 'Private money\nput in',
    deLabel: 'Privateinlage',
    emoji: '👤',
  ),
  _CashCatOption(
    key: "Don't know / other income",
    enLabel: "Don't know /\nother income",
    deLabel: 'Weiß nicht /\nsonstige',
    emoji: '❓',
  ),
];

const List<_CashCatOption> _expenseCatOptions = [
  _CashCatOption(
    key: 'Goods for resale',
    enLabel: 'Goods for resale',
    deLabel: 'Wareneinkauf',
    emoji: '📦',
  ),
  _CashCatOption(
    key: 'Fuel & car',
    enLabel: 'Fuel & car',
    deLabel: 'Kfz & Benzin',
    emoji: '⛽',
  ),
  _CashCatOption(
    key: 'Office supplies',
    enLabel: 'Office supplies',
    deLabel: 'Büromaterial',
    emoji: '📎',
  ),
  _CashCatOption(
    key: 'Postage & shipping',
    enLabel: 'Postage &\nshipping',
    deLabel: 'Porto &\nVersand',
    emoji: '✉️',
  ),
  _CashCatOption(
    key: 'Meal with business partners',
    enLabel: 'Meal with\nbusiness\npartners',
    deLabel: 'Bewirtungs-\nkosten',
    emoji: '🍽️',
  ),
  _CashCatOption(
    key: 'Cleaning',
    enLabel: 'Cleaning',
    deLabel: 'Reinigung',
    emoji: '🧽',
  ),
  _CashCatOption(
    key: 'Repair',
    enLabel: 'Repair',
    deLabel: 'Reparaturen',
    emoji: '🔧',
  ),
  _CashCatOption(
    key: 'Travel & hotel',
    enLabel: 'Travel & hotel',
    deLabel: 'Reise & Hotel',
    emoji: '🧳',
  ),
  _CashCatOption(
    key: 'Cash paid into bank',
    enLabel: 'Cash paid into\nbank',
    deLabel: 'Bankeinzahlung',
    emoji: '🏦',
  ),
  _CashCatOption(
    key: 'Private money taken out',
    enLabel: 'Private money\ntaken out',
    deLabel: 'Privatentnahme',
    emoji: '👤',
  ),
  _CashCatOption(
    key: "Don't know / other",
    enLabel: "Don't know /\nother",
    deLabel: 'Weiß nicht /\nsonstiges',
    emoji: '❓',
  ),
];

bool _categoryHasVat(bool isIncome, String category) {
  if (isIncome) {
    return category == 'Daily takings' ||
        category == "Don't know / other income";
  }
  return category != 'Postage & shipping' &&
      category != 'Cash paid into bank' &&
      category != 'Private money taken out';
}

Future<CashEntry?> showCashMoneyModal({
  required BuildContext context,
  required UserModel user,
  required bool isIncome,
  required int month, // 1-12
  required int year,
  String? initialCategory,
  String? initialAmount,
  String? initialDescription,
}) {
  return showModalBottomSheet<CashEntry>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (_) => _CashMoneyModalBody(
      user: user,
      isIncome: isIncome,
      month: month,
      year: year,
      initialCategory: initialCategory,
      initialAmount: initialAmount,
      initialDescription: initialDescription,
    ),
  );
}

class _CashMoneyModalBody extends StatefulWidget {
  final UserModel user;
  final bool isIncome;
  final int month;
  final int year;
  final String? initialCategory;
  final String? initialAmount;
  final String? initialDescription;

  const _CashMoneyModalBody({
    required this.user,
    required this.isIncome,
    required this.month,
    required this.year,
    this.initialCategory,
    this.initialAmount,
    this.initialDescription,
  });

  @override
  State<_CashMoneyModalBody> createState() => _CashMoneyModalBodyState();
}

class _CashMoneyModalBodyState extends State<_CashMoneyModalBody> {
  final ImagePicker _picker = ImagePicker();
  late final TextEditingController _amountCtrl;
  late final TextEditingController _descCtrl;

  late DateTime _date;
  late String _selectedCategory;
  bool _isGross = true;
  String _vatRate = '19 %'; // '19 %', '7 %', 'none'

  final List<({String? docId, String filename})> _receipts = [];
  bool _uploadingReceipt = false;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    _date = (widget.month == now.month && widget.year == now.year)
        ? now
        : DateTime(widget.year, widget.month, 1);
    _selectedCategory = widget.initialCategory ??
        (widget.isIncome ? 'Daily takings' : 'Goods for resale');
    _amountCtrl = TextEditingController(text: widget.initialAmount ?? '');
    _descCtrl = TextEditingController(text: widget.initialDescription ?? '');
  }

  @override
  void dispose() {
    _amountCtrl.dispose();
    _descCtrl.dispose();
    super.dispose();
  }

  double _parseAmount(String raw) {
    var c = raw.trim().replaceAll('€', '').replaceAll(' ', '');
    if (c.contains(',')) {
      c = c.replaceAll('.', '').replaceAll(',', '.');
    }
    return double.tryParse(c) ?? 0.0;
  }

  double _vatPercentValue() {
    if (!_categoryHasVat(widget.isIncome, _selectedCategory)) return 0.0;
    if (_vatRate.startsWith('19')) return 19.0;
    if (_vatRate.startsWith('7')) return 7.0;
    return 0.0;
  }

  ({double net, double vat, double gross}) _computeBreakdown() {
    final entered = _parseAmount(_amountCtrl.text);
    final pct = _vatPercentValue();
    if (entered <= 0) return (net: 0.0, vat: 0.0, gross: 0.0);
    if (pct == 0.0) return (net: entered, vat: 0.0, gross: entered);
    if (_isGross) {
      final net = entered / (1.0 + pct / 100.0);
      return (net: net, vat: entered - net, gross: entered);
    } else {
      final gross = entered * (1.0 + pct / 100.0);
      return (net: entered, vat: gross - entered, gross: gross);
    }
  }

  Future<void> _pickDate() async {
    final picked = await showDatePicker(
      context: context,
      initialDate: _date,
      firstDate: DateTime(2020),
      lastDate: DateTime(2030),
    );
    if (picked != null && mounted) {
      setState(() => _date = picked);
    }
  }

  Future<void> _attachFromCameraOrGallery(ImageSource source) async {
    try {
      final photo = await _picker.pickImage(source: source, imageQuality: 88);
      if (photo == null) return;
      final bytes = await photo.readAsBytes();
      await _uploadReceiptBytes(
        bytes,
        photo.name.isNotEmpty
            ? photo.name
            : 'kassenbon_${DateTime.now().millisecondsSinceEpoch}.jpg',
      );
    } on PlatformException catch (e) {
      if (mounted) {
        AppSnackbar.error(context, e.message ?? 'Permission denied');
      }
    } catch (e) {
      if (mounted) AppSnackbar.error(context, 'Error: $e');
    }
  }

  Future<void> _attachFromFile() async {
    try {
      final res = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png'],
        allowMultiple: true,
        withData: true,
      );
      if (res == null || res.files.isEmpty) return;
      for (final pf in res.files) {
        var bytes = pf.bytes;
        if (bytes == null && pf.path != null && pf.path!.isNotEmpty) {
          bytes = await File(pf.path!).readAsBytes();
        }
        if (bytes != null && bytes.isNotEmpty) {
          await _uploadReceiptBytes(bytes, pf.name);
        }
      }
    } catch (e) {
      if (mounted) AppSnackbar.error(context, 'Error: $e');
    }
  }

  Future<void> _uploadReceiptBytes(List<int> bytes, String filename) async {
    setState(() => _uploadingReceipt = true);
    final res = await ApiService.uploadDocument(
      filename: filename,
      category: '01_FiBu',
      clientId: widget.user.id,
      bytes: bytes,
      subTypes: const ['Kassebelege'],
      year: widget.year,
      month: widget.month,
    );
    if (!mounted) return;
    setState(() => _uploadingReceipt = false);
    if (res['success'] == true) {
      final doc = res['document'] as DocumentItem?;
      setState(() {
        _receipts.add((
          docId: doc?.id,
          filename: doc?.originalFilename ?? filename,
        ));
      });
    } else {
      AppSnackbar.error(
        context,
        (res['error'] ?? 'Upload failed').toString(),
      );
    }
  }

  Future<void> _saveEntry(bool isDe) async {
    final breakdown = _computeBreakdown();
    final grossAmt = double.parse(breakdown.gross.toStringAsFixed(2));
    if (grossAmt <= 0) {
      AppSnackbar.warning(
        context,
        isDe ? 'Bitte gültigen Betrag eingeben.' : 'Please enter a valid amount.',
      );
      return;
    }

    final hasVat = _categoryHasVat(widget.isIncome, _selectedCategory);
    final effectiveVat = hasVat ? (_vatRate == 'none' ? '0 %' : _vatRate) : '0 %';
    final title = _descCtrl.text.trim().isNotEmpty
        ? _descCtrl.text.trim()
        : _selectedCategory;

    setState(() => _saving = true);
    final firstReceipt = _receipts.isNotEmpty ? _receipts.first : null;
    final res = await ApiService.createCashEntry(
      clientId: widget.user.id,
      title: title,
      amount: grossAmt,
      isIncome: widget.isIncome,
      category: _selectedCategory,
      description: _descCtrl.text.trim().isEmpty ? null : _descCtrl.text.trim(),
      isGross: hasVat ? _isGross : true,
      vatRate: effectiveVat,
      entryDate: _date,
      month: widget.month,
      year: widget.year,
      receiptDocumentId: firstReceipt?.docId,
      receiptFilename: firstReceipt?.filename,
    );

    if (!mounted) return;
    setState(() => _saving = false);

    if (res['success'] == true && res['entry'] is Map<String, dynamic>) {
      Navigator.pop(
        context,
        CashEntry.fromJson(res['entry'] as Map<String, dynamic>),
      );
    } else {
      Navigator.pop(
        context,
        CashEntry(
          title: title,
          amount: grossAmt,
          isIncome: widget.isIncome,
          createdAt: _date,
          category: _selectedCategory,
          description: _descCtrl.text.trim(),
          isGross: hasVat ? _isGross : true,
          vatRate: effectiveVat,
          receiptDocumentId: firstReceipt?.docId,
          receiptFilename: firstReceipt?.filename,
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDe = Tr.currentLang == 'de';
    final categories = widget.isIncome ? _incomeCatOptions : _expenseCatOptions;
    final hasVat = _categoryHasVat(widget.isIncome, _selectedCategory);
    final breakdown = _computeBreakdown();
    final vatPct = _vatPercentValue().round();
    final hasAmt = breakdown.gross > 0;
    final accentColor =
        widget.isIncome ? const Color(0xFF10B981) : AppColors.primary;

    return Container(
      constraints: BoxConstraints(
        maxHeight: MediaQuery.of(context).size.height * 0.92,
      ),
      decoration: const BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.vertical(top: Radius.circular(26)),
        boxShadow: [
          BoxShadow(
            color: Color(0x1F0A4B4E),
            blurRadius: 24,
            offset: Offset(0, -6),
          ),
        ],
      ),
      child: SafeArea(
        top: false,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            // Drag handle
            const SizedBox(height: 10),
            Container(
              width: 40,
              height: 4,
              decoration: BoxDecoration(
                color: AppColors.borderStrong,
                borderRadius: BorderRadius.circular(4),
              ),
            ),

            // Header
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 16, 10),
              child: Row(
                children: [
                  Container(
                    width: 38,
                    height: 38,
                    decoration: BoxDecoration(
                      color: widget.isIncome
                          ? AppColors.emeraldBox
                          : AppColors.redBox,
                      borderRadius: BorderRadius.circular(11),
                    ),
                    child: Icon(
                      widget.isIncome
                          ? Icons.add_circle_rounded
                          : Icons.remove_circle_rounded,
                      color: widget.isIncome
                          ? AppColors.emeraldIcon
                          : AppColors.error,
                      size: 20,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      widget.isIncome
                          ? (isDe ? 'Geld erhalten' : 'Money received')
                          : (isDe ? 'Geld ausgegeben' : 'Money spent'),
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 20,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                  ),
                  GestureDetector(
                    onTap: () => Navigator.pop(context),
                    child: Container(
                      width: 36,
                      height: 36,
                      decoration: BoxDecoration(
                        color: AppColors.background,
                        borderRadius: BorderRadius.circular(11),
                        border: Border.all(color: AppColors.border),
                      ),
                      child: const Icon(
                        Icons.close_rounded,
                        color: AppColors.textSecondary,
                        size: 18,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const Divider(height: 1, color: AppColors.borderLight),

            // Scrollable Body
            Flexible(
              child: SingleChildScrollView(
                physics: const BouncingScrollPhysics(),
                padding: EdgeInsets.fromLTRB(
                  20,
                  16,
                  20,
                  MediaQuery.of(context).viewInsets.bottom + 16,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    // Amount label + Gross/Net toggle
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          hasVat
                              ? (_isGross
                                  ? (isDe
                                      ? 'Betrag inkl. MwSt. (Brutto)'
                                      : 'Amount incl. VAT (gross)')
                                  : (isDe
                                      ? 'Betrag exkl. MwSt. (Netto)'
                                      : 'Amount excl. VAT (net)'))
                              : (isDe ? 'Betrag' : 'Amount'),
                          style: const TextStyle(
                            color: AppColors.textSecondary,
                            fontSize: 13.5,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        if (hasVat)
                          Container(
                            padding: const EdgeInsets.all(3),
                            decoration: BoxDecoration(
                              color: AppColors.background,
                              borderRadius: BorderRadius.circular(20),
                              border: Border.all(color: AppColors.border),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                _pillToggle(
                                  label: isDe ? 'Brutto' : 'Gross',
                                  active: _isGross,
                                  onTap: () => setState(() => _isGross = true),
                                ),
                                _pillToggle(
                                  label: isDe ? 'Netto' : 'Net',
                                  active: !_isGross,
                                  onTap: () => setState(() => _isGross = false),
                                ),
                              ],
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(height: 10),

                    // Large right-aligned Amount input
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 12,
                      ),
                      decoration: BoxDecoration(
                        color: AppColors.background,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: AppColors.border, width: 1.2),
                      ),
                      child: Row(
                        children: [
                          Expanded(
                            child: TextField(
                              controller: _amountCtrl,
                              onChanged: (_) => setState(() {}),
                              textAlign: TextAlign.right,
                              keyboardType:
                                  const TextInputType.numberWithOptions(
                                decimal: true,
                              ),
                              style: const TextStyle(
                                color: AppColors.textPrimary,
                                fontSize: 28,
                                fontWeight: FontWeight.w900,
                              ),
                              decoration: const InputDecoration(
                                hintText: '0,00',
                                hintStyle: TextStyle(
                                  color: AppColors.textTertiary,
                                  fontSize: 28,
                                  fontWeight: FontWeight.w900,
                                ),
                                border: InputBorder.none,
                                isDense: true,
                                contentPadding: EdgeInsets.zero,
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Text(
                            '€',
                            style: TextStyle(
                              color: accentColor,
                              fontSize: 26,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 16),

                    // Date
                    Text(
                      isDe ? 'Datum' : 'Date',
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 13.5,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 8),
                    GestureDetector(
                      onTap: _pickDate,
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 14,
                          vertical: 13,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.background,
                          borderRadius: BorderRadius.circular(13),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              '${_date.day.toString().padLeft(2, '0')}.${_date.month.toString().padLeft(2, '0')}.${_date.year}',
                              style: const TextStyle(
                                color: AppColors.textPrimary,
                                fontSize: 14,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const Icon(
                              Icons.calendar_today_rounded,
                              color: AppColors.textSecondary,
                              size: 16,
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 18),

                    // What was it for? Category Grid
                    Text(
                      isDe ? 'Wofür war es?' : 'What was it for?',
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 13.5,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 10),
                    GridView.builder(
                      shrinkWrap: true,
                      physics: const NeverScrollableScrollPhysics(),
                      gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                        crossAxisCount: widget.isIncome ? 2 : 3,
                        mainAxisSpacing: 10,
                        crossAxisSpacing: 10,
                        mainAxisExtent: widget.isIncome ? 84 : 96,
                      ),
                      itemCount: categories.length,
                      itemBuilder: (ctx, idx) {
                        final cat = categories[idx];
                        final selected = _selectedCategory == cat.key;
                        return GestureDetector(
                          onTap: () =>
                              setState(() => _selectedCategory = cat.key),
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 160),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 8,
                            ),
                            decoration: BoxDecoration(
                              color: selected
                                  ? AppColors.emeraldBox
                                  : AppColors.background,
                              borderRadius: BorderRadius.circular(14),
                              border: Border.all(
                                color: selected
                                    ? const Color(0xFF10B981)
                                    : AppColors.border,
                                width: selected ? 1.6 : 1,
                              ),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Text(
                                  cat.emoji,
                                  style: const TextStyle(fontSize: 18),
                                ),
                                const SizedBox(height: 6),
                                Flexible(
                                  child: Text(
                                    isDe ? cat.deLabel : cat.enLabel,
                                    maxLines: 3,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(
                                      color: selected
                                          ? AppColors.emeraldIcon
                                          : AppColors.textPrimary,
                                      fontSize: 11,
                                      fontWeight: selected
                                          ? FontWeight.w800
                                          : FontWeight.w700,
                                      height: 1.15,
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
                          ? 'Nichts passt oder unsicher? Wählen Sie „Weiß nicht“ und beschreiben Sie es unten. Ihr Steuerberater ordnet es zu.'
                          : 'Nothing fits or not sure? Choose “Don’t know” and describe it below in your own words. Your tax office will assign it.',
                      style: const TextStyle(
                        color: AppColors.textSecondary,
                        fontSize: 11.5,
                        height: 1.35,
                      ),
                    ),

                    // Conditional VAT Rate section
                    if (hasVat) ...[
                      const SizedBox(height: 18),
                      Text(
                        isDe
                            ? 'MwSt.-Satz auf dem Beleg'
                            : 'VAT rate on the receipt',
                        style: const TextStyle(
                          color: AppColors.textPrimary,
                          fontSize: 13.5,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      const SizedBox(height: 10),
                      Row(
                        children: [
                          for (final opt in const ['19 %', '7 %', 'none'])
                            GestureDetector(
                              onTap: () => setState(() => _vatRate = opt),
                              child: Container(
                                margin: const EdgeInsets.only(right: 10),
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 18,
                                  vertical: 9,
                                ),
                                decoration: BoxDecoration(
                                  color: _vatRate == opt
                                      ? AppColors.emeraldBox
                                      : AppColors.background,
                                  borderRadius: BorderRadius.circular(20),
                                  border: Border.all(
                                    color: _vatRate == opt
                                        ? const Color(0xFF10B981)
                                        : AppColors.border,
                                    width: _vatRate == opt ? 1.5 : 1,
                                  ),
                                ),
                                child: Text(
                                  opt == 'none'
                                      ? (isDe ? 'keine' : 'none')
                                      : opt,
                                  style: TextStyle(
                                    color: _vatRate == opt
                                        ? AppColors.emeraldIcon
                                        : AppColors.textPrimary,
                                    fontSize: 13,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        isDe
                            ? 'Steht unten auf dem Beleg. Im Zweifel 19 % lassen.'
                            : 'Printed at the bottom of the receipt. If unsure, keep 19 %.',
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 11.5,
                        ),
                      ),
                      const SizedBox(height: 10),
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: AppColors.background,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Column(
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  isDe ? 'Netto' : 'Net',
                                  style: const TextStyle(
                                    color: AppColors.textSecondary,
                                    fontSize: 12.5,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                Text(
                                  hasAmt
                                      ? '${breakdown.net.toStringAsFixed(2)} €'
                                      : '– €',
                                  style: const TextStyle(
                                    color: AppColors.textPrimary,
                                    fontSize: 12.5,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 5),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  isDe ? 'MwSt $vatPct %' : 'VAT $vatPct %',
                                  style: const TextStyle(
                                    color: AppColors.textSecondary,
                                    fontSize: 12.5,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                Text(
                                  hasAmt
                                      ? '${breakdown.vat.toStringAsFixed(2)} €'
                                      : '– €',
                                  style: const TextStyle(
                                    color: AppColors.textPrimary,
                                    fontSize: 12.5,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ],
                            ),
                            const Divider(height: 16, color: AppColors.border),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  widget.isIncome
                                      ? (isDe
                                          ? 'Brutto – geht in die Kasse'
                                          : 'Gross – goes into the till')
                                      : (isDe
                                          ? 'Brutto – geht aus der Kasse'
                                          : 'Gross – comes out of the till'),
                                  style: const TextStyle(
                                    color: AppColors.textPrimary,
                                    fontSize: 13,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                                Text(
                                  hasAmt
                                      ? '${breakdown.gross.toStringAsFixed(2)} €'
                                      : '– €',
                                  style: TextStyle(
                                    color: accentColor,
                                    fontSize: 13.5,
                                    fontWeight: FontWeight.w900,
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ],

                    const SizedBox(height: 18),
                    // Short description
                    Text(
                      isDe ? 'Kurzbeschreibung' : 'Short description',
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 13.5,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: _descCtrl,
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 14,
                        fontWeight: FontWeight.w600,
                      ),
                      decoration: InputDecoration(
                        hintText: widget.isIncome
                            ? (isDe
                                ? 'z. B. Tageslosung laut Z-Bon'
                                : 'e.g. daily takings per Z report')
                            : (isDe
                                ? 'z. B. Druckerpapier von Media Markt'
                                : 'e.g. printer paper from Media Markt'),
                        hintStyle: const TextStyle(
                          color: AppColors.textTertiary,
                        ),
                        filled: true,
                        fillColor: AppColors.background,
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(13),
                          borderSide: const BorderSide(color: AppColors.border),
                        ),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(13),
                          borderSide: const BorderSide(color: AppColors.border),
                        ),
                        focusedBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(13),
                          borderSide: const BorderSide(
                            color: Color(0xFF10B981),
                          ),
                        ),
                      ),
                    ),

                    const SizedBox(height: 18),
                    // Receipt
                    Text(
                      isDe ? 'Beleg' : 'Receipt',
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 13.5,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: _receiptBtn(
                            icon: Icons.camera_alt_outlined,
                            label: isDe ? 'Kamera' : 'Camera',
                            onTap: _uploadingReceipt
                                ? null
                                : () => _attachFromCameraOrGallery(
                                      ImageSource.camera,
                                    ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: _receiptBtn(
                            icon: Icons.photo_library_outlined,
                            label: isDe ? 'Galerie' : 'Gallery',
                            onTap: _uploadingReceipt
                                ? null
                                : () => _attachFromCameraOrGallery(
                                      ImageSource.gallery,
                                    ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: _receiptBtn(
                            icon: Icons.description_outlined,
                            label: isDe ? 'Datei / PDF' : 'File / PDF',
                            onTap: _uploadingReceipt ? null : _attachFromFile,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Text(
                      isDe
                          ? 'Foto vom Beleg, Bild aus der Galerie oder PDF – mehrere sind möglich.'
                          : 'Photo of the receipt, image from your gallery or PDF – several are fine.',
                      style: const TextStyle(
                        color: AppColors.textSecondary,
                        fontSize: 11.5,
                      ),
                    ),
                    if (_uploadingReceipt) ...[
                      const SizedBox(height: 10),
                      const LinearProgressIndicator(
                        color: Color(0xFF10B981),
                        backgroundColor: AppColors.borderLight,
                      ),
                    ],
                    if (_receipts.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: _receipts
                            .map(
                              (r) => Chip(
                                backgroundColor: AppColors.emeraldBox,
                                side: const BorderSide(
                                  color: Color(0xFF10B981),
                                ),
                                label: Text(
                                  '📎 ${r.filename}',
                                  style: const TextStyle(
                                    color: AppColors.emeraldIcon,
                                    fontSize: 11,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                                deleteIcon: const Icon(
                                  Icons.close_rounded,
                                  size: 14,
                                  color: AppColors.emeraldIcon,
                                ),
                                onDeleted: () =>
                                    setState(() => _receipts.remove(r)),
                              ),
                            )
                            .toList(),
                      ),
                    ],
                  ],
                ),
              ),
            ),

            // Bottom Action Bar: Cancel + Save entry
            Container(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
              decoration: const BoxDecoration(
                color: AppColors.surface,
                border: Border(top: BorderSide(color: AppColors.borderLight)),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () => Navigator.pop(context),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: AppColors.textPrimary,
                        side: const BorderSide(color: AppColors.border),
                        padding: const EdgeInsets.symmetric(vertical: 14),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                        ),
                      ),
                      child: Text(
                        isDe ? 'Abbrechen' : 'Cancel',
                        style: const TextStyle(
                          fontWeight: FontWeight.w800,
                          fontSize: 14.5,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    flex: 3,
                    child: ElevatedButton(
                      onPressed: _saving ? null : () => _saveEntry(isDe),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF10B981),
                        foregroundColor: Colors.white,
                        elevation: 0,
                        padding: const EdgeInsets.symmetric(vertical: 14),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                        ),
                      ),
                      child: _saving
                          ? const SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(
                                strokeWidth: 2.2,
                                color: Colors.white,
                              ),
                            )
                          : Text(
                              isDe ? 'Eintrag speichern' : 'Save entry',
                              style: const TextStyle(
                                fontWeight: FontWeight.w900,
                                fontSize: 15,
                              ),
                            ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _pillToggle({
    required String label,
    required bool active,
    required VoidCallback onTap,
  }) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
        decoration: BoxDecoration(
          color: active ? const Color(0xFF10B981) : Colors.transparent,
          borderRadius: BorderRadius.circular(16),
        ),
        child: Text(
          label,
          style: TextStyle(
            color: active ? Colors.white : AppColors.textSecondary,
            fontSize: 12,
            fontWeight: FontWeight.w800,
          ),
        ),
      ),
    );
  }

  Widget _receiptBtn({
    required IconData icon,
    required String label,
    VoidCallback? onTap,
  }) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 14),
        decoration: BoxDecoration(
          color: AppColors.emeraldBox,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(
            color: const Color(0xFF10B981).withValues(alpha: 0.35),
          ),
        ),
        child: Column(
          children: [
            Icon(icon, color: AppColors.emeraldIcon, size: 22),
            const SizedBox(height: 6),
            Text(
              label,
              style: const TextStyle(
                color: AppColors.emeraldIcon,
                fontSize: 12.5,
                fontWeight: FontWeight.w800,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
