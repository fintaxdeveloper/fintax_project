import 'dart:convert';
import 'dart:io';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';
import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../models/document_item.dart';
import '../../../../../services/api_service.dart';
import '../../../../../services/auth_service.dart';
import '../../../authentication/models/user_model.dart';
import 'cash_screen.dart';

class CashCategoryOption {
  final String key;
  final bool isIncome;
  final String labelEn;
  final String labelDe;

  const CashCategoryOption({
    required this.key,
    required this.isIncome,
    required this.labelEn,
    required this.labelDe,
  });

  factory CashCategoryOption.fromJson(Map<String, dynamic> json) {
    final typeStr = (json['type'] ?? '').toString().toLowerCase();
    final isInc = json['is_income'] == true || typeStr == 'einnahme';
    final key = (json['key'] ?? '').toString();
    return CashCategoryOption(
      key: key,
      isIncome: isInc,
      labelEn: (json['label_en'] ?? key).toString(),
      labelDe: (json['label_de'] ?? json['label_en'] ?? key).toString(),
    );
  }

  String label(bool isDe) => isDe ? labelDe : labelEn;
}

class CashBookRowData {
  DateTime date;
  bool isIncome;
  final TextEditingController amountController;
  String category;
  final TextEditingController textController;
  String? receiptDocumentId;
  String? receiptFilename;

  CashBookRowData({
    required this.date,
    required this.isIncome,
    required String amount,
    required this.category,
    required String text,
    this.receiptDocumentId,
    this.receiptFilename,
  })  : amountController = TextEditingController(text: amount),
        textController = TextEditingController(text: text);

  void dispose() {
    amountController.dispose();
    textController.dispose();
  }
}

class AddCashEntryScreen extends StatefulWidget {
  final UserModel user;
  final bool isIncome;
  final int? month; // 1-12
  final int? year;
  final String? initialCategory;
  final String? initialAmount;
  final String? initialDescription;

  const AddCashEntryScreen({
    super.key,
    required this.user,
    required this.isIncome,
    this.month,
    this.year,
    this.initialCategory,
    this.initialAmount,
    this.initialDescription,
  });

  @override
  State<AddCashEntryScreen> createState() => _AddCashEntryScreenState();
}

class _AddCashEntryScreenState extends State<AddCashEntryScreen> {
  final ImagePicker _picker = ImagePicker();
  final List<CashBookRowData> _rows = [];
  List<CashCategoryOption> _categories = [];
  bool _loadingCategories = true;
  String? _categoriesError;
  bool _saving = false;
  bool _scanning = false;
  int? _attachingRowIdx;

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    final targetMonth = widget.month ?? now.month;
    final targetYear = widget.year ?? now.year;
    final initialDate = (targetMonth == now.month && targetYear == now.year)
        ? now
        : DateTime(targetYear, targetMonth, 1);

    _rows.add(
      CashBookRowData(
        date: initialDate.isBefore(DateTime(2020)) ? now : initialDate,
        isIncome: widget.isIncome,
        amount: widget.initialAmount ?? '',
        category: widget.initialCategory ??
            (widget.isIncome ? 'daily_takings' : 'fuel_car'),
        text: widget.initialDescription ?? '',
      ),
    );
    _fetchCategories();
  }

  Future<void> _fetchCategories() async {
    setState(() {
      _loadingCategories = true;
      _categoriesError = null;
    });
    try {
      final headers = <String, String>{'Content-Type': 'application/json'};
      final token = AuthService.instance.token;
      if (token != null && token.isNotEmpty) {
        headers['Authorization'] = 'Bearer $token';
      }
      final res = await http
          .get(
            Uri.parse('${ApiService.baseUrl}/cash-categories'),
            headers: headers,
          )
          .timeout(const Duration(seconds: 12));

      if (!mounted) return;
      if (res.statusCode == 200) {
        final decoded = jsonDecode(res.body);
        final rawList = decoded is List
            ? decoded
            : (decoded is Map && decoded['categories'] is List
                  ? decoded['categories'] as List
                  : <dynamic>[]);
        final parsed = rawList
            .whereType<Map>()
            .map((e) => CashCategoryOption.fromJson(Map<String, dynamic>.from(e)))
            .where((c) => c.key.isNotEmpty)
            .toList();

        setState(() {
          _categories = parsed;
          _loadingCategories = false;
          for (final row in _rows) {
            final allowed = _categoriesForType(row.isIncome);
            if (allowed.isNotEmpty && !allowed.any((c) => c.key == row.category)) {
              row.category = allowed.first.key;
            }
          }
        });
      } else {
        setState(() {
          _loadingCategories = false;
          _categoriesError = 'HTTP ${res.statusCode}';
        });
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loadingCategories = false;
        _categoriesError = e.toString();
      });
    }
  }

  List<CashCategoryOption> _categoriesForType(bool isIncome) {
    return _categories.where((c) => c.isIncome == isIncome).toList();
  }

  @override
  void dispose() {
    for (var r in _rows) {
      r.dispose();
    }
    super.dispose();
  }

  Future<({List<int> bytes, String filename})?> _pickReceiptOrPageFile(
    bool isDe,
  ) async {
    String? choice;
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                isDe ? 'Beleg / Seite auswählen' : 'Select receipt or page',
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 17,
                  fontWeight: FontWeight.w900,
                ),
              ),
              const SizedBox(height: 12),
              ListTile(
                leading: const Icon(Icons.camera_alt_rounded, color: AppColors.emeraldIcon),
                title: Text(isDe ? 'Foto aufnehmen (Kamera)' : 'Take photo (Camera)'),
                onTap: () {
                  choice = 'camera';
                  Navigator.pop(ctx);
                },
              ),
              ListTile(
                leading: const Icon(Icons.photo_library_rounded, color: AppColors.blueIcon),
                title: Text(isDe ? 'Aus Galerie wählen' : 'Choose from gallery'),
                onTap: () {
                  choice = 'gallery';
                  Navigator.pop(ctx);
                },
              ),
              ListTile(
                leading: const Icon(Icons.picture_as_pdf_rounded, color: AppColors.purpleIcon),
                title: Text(isDe ? 'PDF / Datei wählen' : 'Choose PDF / file'),
                onTap: () {
                  choice = 'file';
                  Navigator.pop(ctx);
                },
              ),
            ],
          ),
        ),
      ),
    );

    if (choice == null) return null;
    try {
      if (choice == 'camera' || choice == 'gallery') {
        final photo = await _picker.pickImage(
          source: choice == 'camera' ? ImageSource.camera : ImageSource.gallery,
          imageQuality: 88,
        );
        if (photo == null) return null;
        final bytes = await photo.readAsBytes();
        return (
          bytes: bytes,
          filename: photo.name.isNotEmpty
              ? photo.name
              : 'kassenbon_${DateTime.now().millisecondsSinceEpoch}.jpg',
        );
      } else {
        final res = await FilePicker.platform.pickFiles(
          type: FileType.custom,
          allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png'],
          withData: true,
        );
        if (res == null || res.files.isEmpty) return null;
        final pf = res.files.first;
        var bytes = pf.bytes;
        if (bytes == null && pf.path != null && pf.path!.isNotEmpty) {
          bytes = await File(pf.path!).readAsBytes();
        }
        if (bytes == null || bytes.isEmpty) return null;
        return (bytes: bytes, filename: pf.name);
      }
    } on PlatformException catch (e) {
      if (mounted) {
        AppSnackbar.error(context, e.message ?? 'Permission denied');
      }
      return null;
    } catch (e) {
      if (mounted) {
        AppSnackbar.error(context, 'Error: $e');
      }
      return null;
    }
  }

  Future<void> _photographPage() async {
    final isDe = Tr.currentLang == 'de';
    final picked = await _pickReceiptOrPageFile(isDe);
    if (picked == null || !mounted) return;

    setState(() => _scanning = true);
    final res = await ApiService.scanCashReceiptOrPage(
      clientId: widget.user.id,
      bytes: picked.bytes,
      filename: picked.filename,
    );
    if (!mounted) return;
    setState(() => _scanning = false);

    if (res['success'] == true) {
      final docId = res['documentId']?.toString();
      final fname = (res['filename'] ?? picked.filename).toString();
      final rawRows = (res['rows'] is List) ? (res['rows'] as List) : [];

      if (rawRows.isEmpty) {
        setState(() {
          if (_rows.isNotEmpty) {
            _rows.first.receiptDocumentId = docId;
            _rows.first.receiptFilename = fname;
          }
        });
        AppSnackbar.warning(
          context,
          isDe
              ? 'Beleg gespeichert, aber Betrag nicht klar erkannt. Bitte manuell eintragen.'
              : 'Receipt saved, but amount was not clearly detected. Please enter manually.',
        );
        return;
      }

      setState(() {
        if (_rows.length == 1 &&
            _rows.first.amountController.text.trim().isEmpty &&
            _rows.first.textController.text.trim().isEmpty) {
          _rows.first.dispose();
          _rows.clear();
        }
        for (final item in rawRows) {
          if (item is! Map) continue;
          final parsedDate = DateTime.tryParse((item['date'] ?? '').toString()) ??
              DateTime.now();
          final isInc = item['is_income'] == true;
          final amt = (item['amount'] is num)
              ? (item['amount'] as num).toDouble()
              : double.tryParse((item['amount'] ?? '0').toString()) ?? 0.0;
          final allowed = _categoriesForType(isInc);
          final scannedCat = (item['category'] ?? '').toString();
          final validKey = allowed.any((c) => c.key == scannedCat)
              ? scannedCat
              : (allowed.isNotEmpty
                  ? allowed.first.key
                  : (isInc ? 'daily_takings' : 'fuel_car'));
          _rows.add(
            CashBookRowData(
              date: parsedDate,
              isIncome: isInc,
              amount: amt > 0 ? amt.toStringAsFixed(2) : '',
              category: validKey,
              text: (item['description'] ?? '').toString(),
              receiptDocumentId: docId,
              receiptFilename: fname,
            ),
          );
        }
      });

      AppSnackbar.success(
        context,
        isDe
            ? '${rawRows.length} Zeile(n) per OCR ausgelesen & Beleg verknüpft!'
            : '${rawRows.length} row(s) extracted by OCR & receipt attached!',
      );
    } else {
      AppSnackbar.error(
        context,
        (res['error'] ?? (isDe ? 'Scan fehlgeschlagen' : 'Scan failed')).toString(),
      );
    }
  }

  Future<void> _attachReceiptToRow(int index) async {
    final isDe = Tr.currentLang == 'de';
    final picked = await _pickReceiptOrPageFile(isDe);
    if (picked == null || !mounted) return;

    setState(() => _attachingRowIdx = index);
    final res = await ApiService.uploadDocument(
      filename: picked.filename,
      category: '01_FiBu',
      clientId: widget.user.id,
      bytes: picked.bytes,
      subTypes: const ['Kassebelege'],
      year: widget.year ?? _rows[index].date.year,
      month: widget.month ?? _rows[index].date.month,
    );
    if (!mounted) return;
    setState(() => _attachingRowIdx = null);

    if (res['success'] == true) {
      final doc = res['document'] as DocumentItem?;
      setState(() {
        _rows[index].receiptDocumentId = doc?.id;
        _rows[index].receiptFilename = doc?.originalFilename ?? picked.filename;
      });
      AppSnackbar.success(
        context,
        isDe ? 'Kassenbeleg angehängt!' : 'Cash receipt attached!',
      );
    } else {
      AppSnackbar.error(
        context,
        (res['error'] ?? (isDe ? 'Upload fehlgeschlagen' : 'Upload failed')).toString(),
      );
    }
  }

  double _parseAmount(String raw) {
    var cleaned = raw.trim().replaceAll('€', '').replaceAll(' ', '');
    if (cleaned.contains(',')) {
      cleaned = cleaned.replaceAll('.', '').replaceAll(',', '.');
    }
    return double.tryParse(cleaned) ?? 0.0;
  }

  Future<void> _submitAll() async {
    final isDe = Tr.currentLang == 'de';
    if (_categories.isEmpty) {
      AppSnackbar.error(
        context,
        isDe
            ? 'Kategorien konnten nicht vom Server geladen werden.'
            : 'Categories could not be loaded from server.',
      );
      return;
    }

    setState(() => _saving = true);
    CashEntry? lastCreated;

    try {
      for (var row in _rows) {
        final amt = _parseAmount(row.amountController.text);
        if (amt <= 0) continue;

        final catOption = _categories.where((c) => c.key == row.category).firstOrNull;
        final title = row.textController.text.trim().isNotEmpty
            ? row.textController.text.trim()
            : (catOption?.label(isDe) ?? row.category);

        final targetMonth = widget.month ?? row.date.month;
        final targetYear = widget.year ?? row.date.year;
        final grossAmount = double.parse(amt.toStringAsFixed(2));

        final apiRes = await ApiService.createCashEntry(
          clientId: widget.user.id,
          title: title,
          amount: grossAmount,
          isIncome: row.isIncome,
          category: row.category,
          description: row.textController.text.trim().isEmpty
              ? null
              : row.textController.text.trim(),
          entryDate: row.date,
          month: targetMonth,
          year: targetYear,
          receiptDocumentId: row.receiptDocumentId,
          receiptFilename: row.receiptFilename,
        );

        if (apiRes['success'] == true && apiRes['entry'] is Map<String, dynamic>) {
          lastCreated = CashEntry.fromJson(apiRes['entry'] as Map<String, dynamic>);
        } else {
          if (!mounted) return;
          setState(() => _saving = false);
          AppSnackbar.error(
            context,
            (apiRes['error'] ?? (isDe ? 'Speichern fehlgeschlagen' : 'Save failed')).toString(),
          );
          return;
        }
      }

      if (!mounted) return;
      setState(() => _saving = false);
      AppSnackbar.success(
        context,
        isDe ? 'Einträge erfolgreich gespeichert' : 'Entries saved successfully',
      );
      Navigator.pop(context, lastCreated);
    } catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      AppSnackbar.error(context, 'Error: $e');
    }
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: Tr.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';
        final incomeCategories = _categoriesForType(true);
        final expenseCategories = _categoriesForType(false);

        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: Column(
              children: [
                // Top App Bar Header
                Container(
                  padding: const EdgeInsets.fromLTRB(20, 16, 20, 14),
                  decoration: const BoxDecoration(
                    color: AppColors.surface,
                    border: Border(bottom: BorderSide(color: AppColors.borderLight)),
                    boxShadow: [
                      BoxShadow(color: Color(0x060A4B4E), blurRadius: 8, offset: Offset(0, 2)),
                    ],
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              isDe ? 'Aus Kassenbuch hinzufügen' : 'Add entries from cash book',
                              style: const TextStyle(
                                color: AppColors.textPrimary,
                                fontSize: 18,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                            const SizedBox(height: 3),
                            Text(
                              isDe
                                  ? 'Handschriftliche Einträge Zeile für Zeile erfassen oder Seite scannen.'
                                  : 'Capture handwritten entries line by line or scan the page.',
                              style: const TextStyle(
                                color: AppColors.textSecondary,
                                fontSize: 12,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          ],
                        ),
                      ),
                      GestureDetector(
                        onTap: () => Navigator.pop(context),
                        child: Container(
                          width: 38,
                          height: 38,
                          decoration: BoxDecoration(
                            color: AppColors.background,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: const Icon(Icons.close_rounded, color: AppColors.textPrimary, size: 20),
                        ),
                      ),
                    ],
                  ),
                ),
                // Scrollable Content Area
                Expanded(
                  child: _loadingCategories
                      ? const Center(
                          child: CircularProgressIndicator(color: AppColors.primary),
                        )
                      : _categoriesError != null && _categories.isEmpty
                          ? Center(
                              child: Padding(
                                padding: const EdgeInsets.all(24),
                                child: Column(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Text(
                                      isDe
                                          ? 'Kategorien konnten nicht geladen werden ($_categoriesError)'
                                          : 'Could not load categories ($_categoriesError)',
                                      textAlign: TextAlign.center,
                                      style: const TextStyle(
                                        color: AppColors.textPrimary,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                    const SizedBox(height: 12),
                                    ElevatedButton(
                                      onPressed: _fetchCategories,
                                      child: Text(isDe ? 'Erneut versuchen' : 'Retry'),
                                    ),
                                  ],
                                ),
                              ),
                            )
                          : ListView(
                              physics: const BouncingScrollPhysics(),
                              padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
                              children: [
                                // Photograph Page Banner Card
                                GestureDetector(
                                  onTap: _scanning ? null : _photographPage,
                                  child: Container(
                                    padding: const EdgeInsets.all(16),
                                    decoration: BoxDecoration(
                                      gradient: const LinearGradient(
                                        colors: [Color(0xFF0A4B4E), Color(0xFF10787D)],
                                        begin: Alignment.topLeft,
                                        end: Alignment.bottomRight,
                                      ),
                                      borderRadius: BorderRadius.circular(18),
                                      boxShadow: const [
                                        BoxShadow(color: Color(0x1A0A4B4E), blurRadius: 10, offset: Offset(0, 4)),
                                      ],
                                    ),
                                    child: Row(
                                      children: [
                                        Container(
                                          padding: const EdgeInsets.all(12),
                                          decoration: BoxDecoration(
                                            color: Colors.white.withValues(alpha: 0.2),
                                            borderRadius: BorderRadius.circular(14),
                                          ),
                                          child: _scanning
                                              ? const SizedBox(
                                                  width: 24,
                                                  height: 24,
                                                  child: CircularProgressIndicator(
                                                    color: Colors.white,
                                                    strokeWidth: 2.2,
                                                  ),
                                                )
                                              : const Icon(Icons.camera_alt_rounded, color: Colors.white, size: 24),
                                        ),
                                        const SizedBox(width: 14),
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                _scanning
                                                    ? (isDe ? 'OCR scannt Beleg...' : 'Scanning receipt with OCR...')
                                                    : (isDe ? 'Beleg / Seite fotografieren (OCR)' : 'Scan receipt or page (OCR)'),
                                                style: const TextStyle(
                                                  color: Colors.white,
                                                  fontSize: 15,
                                                  fontWeight: FontWeight.w900,
                                                ),
                                              ),
                                              const SizedBox(height: 2),
                                              Text(
                                                isDe
                                                    ? 'KI liest das Kassenbuch und füllt Einträge aus'
                                                    : 'AI reads lines and populates entries automatically',
                                                style: const TextStyle(
                                                  color: Colors.white70,
                                                  fontSize: 11.5,
                                                  fontWeight: FontWeight.w600,
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                        const Icon(Icons.arrow_forward_ios_rounded, color: Colors.white70, size: 16),
                                      ],
                                    ),
                                  ),
                                ),
                                const SizedBox(height: 18),
                                Row(
                                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                  children: [
                                    Text(
                                      isDe ? 'Buchungszeilen (${_rows.length})' : 'Entry Rows (${_rows.length})',
                                      style: const TextStyle(
                                        color: AppColors.textPrimary,
                                        fontSize: 14,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                    TextButton.icon(
                                      onPressed: () {
                                        final defaultCats = widget.isIncome ? incomeCategories : expenseCategories;
                                        setState(() {
                                          _rows.add(
                                            CashBookRowData(
                                              date: DateTime.now(),
                                              isIncome: widget.isIncome,
                                              amount: '',
                                              category: defaultCats.isNotEmpty
                                                  ? defaultCats.first.key
                                                  : (widget.isIncome ? 'daily_takings' : 'fuel_car'),
                                              text: '',
                                            ),
                                          );
                                        });
                                      },
                                      icon: const Icon(Icons.add_circle_outline_rounded, size: 16, color: AppColors.primary),
                                      label: Text(
                                        isDe ? 'Zeile hinzufügen' : 'Add Row',
                                        style: const TextStyle(
                                          color: AppColors.primary,
                                          fontWeight: FontWeight.w800,
                                          fontSize: 13,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 8),
                                // Mobile Card List for Entries
                                ..._rows.asMap().entries.map((entry) {
                                  final index = entry.key;
                                  final row = entry.value;
                                  final categories = row.isIncome ? incomeCategories : expenseCategories;
                                  if (categories.isNotEmpty && !categories.any((c) => c.key == row.category)) {
                                    row.category = categories.first.key;
                                  }

                                  return Container(
                                    margin: const EdgeInsets.only(bottom: 14),
                                    padding: const EdgeInsets.all(14),
                                    decoration: BoxDecoration(
                                      color: AppColors.surface,
                                      borderRadius: BorderRadius.circular(16),
                                      border: Border.all(color: AppColors.border),
                                      boxShadow: const [
                                        BoxShadow(color: Color(0x060A4B4E), blurRadius: 6, offset: Offset(0, 2)),
                                      ],
                                    ),
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        // Card Top Row: Number & Delete
                                        Row(
                                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                          children: [
                                            Container(
                                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                                              decoration: BoxDecoration(
                                                color: AppColors.background,
                                                borderRadius: BorderRadius.circular(8),
                                                border: Border.all(color: AppColors.border),
                                              ),
                                              child: Text(
                                                '# ${index + 1}',
                                                style: const TextStyle(
                                                  color: AppColors.textPrimary,
                                                  fontSize: 11,
                                                  fontWeight: FontWeight.w800,
                                                ),
                                              ),
                                            ),
                                            if (_rows.length > 1)
                                              GestureDetector(
                                                onTap: () {
                                                  setState(() {
                                                    _rows[index].dispose();
                                                    _rows.removeAt(index);
                                                  });
                                                },
                                                child: Container(
                                                  padding: const EdgeInsets.all(6),
                                                  decoration: BoxDecoration(
                                                    color: const Color(0xFFEF4444).withValues(alpha: 0.1),
                                                    borderRadius: BorderRadius.circular(8),
                                                  ),
                                                  child: const Icon(
                                                    Icons.delete_outline_rounded,
                                                    color: Color(0xFFEF4444),
                                                    size: 16,
                                                  ),
                                                ),
                                              ),
                                          ],
                                        ),
                                        const SizedBox(height: 12),
                                        // Type & Amount Row
                                        Row(
                                          children: [
                                            // Type Selector
                                            Expanded(
                                              flex: 4,
                                              child: Column(
                                                crossAxisAlignment: CrossAxisAlignment.start,
                                                children: [
                                                  Text(
                                                    isDe ? 'Typ' : 'Type',
                                                    style: const TextStyle(
                                                      color: AppColors.textSecondary,
                                                      fontSize: 11,
                                                      fontWeight: FontWeight.w700,
                                                    ),
                                                  ),
                                                  const SizedBox(height: 4),
                                                  Container(
                                                    padding: const EdgeInsets.symmetric(horizontal: 10),
                                                    decoration: BoxDecoration(
                                                      color: AppColors.background,
                                                      borderRadius: BorderRadius.circular(10),
                                                      border: Border.all(color: AppColors.border),
                                                    ),
                                                    child: DropdownButtonHideUnderline(
                                                      child: DropdownButton<bool>(
                                                        value: row.isIncome,
                                                        isExpanded: true,
                                                        dropdownColor: AppColors.surface,
                                                        style: const TextStyle(
                                                          color: AppColors.textPrimary,
                                                          fontSize: 13,
                                                          fontWeight: FontWeight.w700,
                                                        ),
                                                        items: [
                                                          DropdownMenuItem(
                                                            value: false,
                                                            child: Text(
                                                              isDe ? 'Ausgabe' : 'Expense',
                                                              style: const TextStyle(
                                                                color: Color(0xFFEF4444),
                                                                fontWeight: FontWeight.w800,
                                                              ),
                                                            ),
                                                          ),
                                                          DropdownMenuItem(
                                                            value: true,
                                                            child: Text(
                                                              isDe ? 'Einnahme' : 'Income',
                                                              style: const TextStyle(
                                                                color: Color(0xFF10B981),
                                                                fontWeight: FontWeight.w800,
                                                              ),
                                                            ),
                                                          ),
                                                        ],
                                                        onChanged: (val) {
                                                          if (val != null) {
                                                            setState(() {
                                                              row.isIncome = val;
                                                              final newCats = val ? incomeCategories : expenseCategories;
                                                              if (newCats.isNotEmpty) {
                                                                row.category = newCats.first.key;
                                                              }
                                                            });
                                                          }
                                                        },
                                                      ),
                                                    ),
                                                  ),
                                                ],
                                              ),
                                            ),
                                            const SizedBox(width: 10),
                                            // Amount Field
                                            Expanded(
                                              flex: 5,
                                              child: Column(
                                                crossAxisAlignment: CrossAxisAlignment.start,
                                                children: [
                                                  Text(
                                                    isDe ? 'Betrag (€)' : 'Amount (€)',
                                                    overflow: TextOverflow.ellipsis,
                                                    style: const TextStyle(
                                                      color: AppColors.textSecondary,
                                                      fontSize: 11,
                                                      fontWeight: FontWeight.w700,
                                                    ),
                                                  ),
                                                  const SizedBox(height: 4),
                                                  TextField(
                                                    controller: row.amountController,
                                                    onChanged: (_) => setState(() {}),
                                                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                                    style: const TextStyle(
                                                      color: AppColors.textPrimary,
                                                      fontSize: 14,
                                                      fontWeight: FontWeight.w900,
                                                    ),
                                                    decoration: InputDecoration(
                                                      hintText: '0,00',
                                                      hintStyle: TextStyle(
                                                        color: AppColors.textSecondary.withValues(alpha: 0.4),
                                                      ),
                                                      filled: true,
                                                      fillColor: AppColors.background,
                                                      contentPadding: const EdgeInsets.symmetric(
                                                        horizontal: 12,
                                                        vertical: 10,
                                                      ),
                                                      suffixText: '€',
                                                      border: OutlineInputBorder(
                                                        borderRadius: BorderRadius.circular(10),
                                                        borderSide: const BorderSide(color: AppColors.border),
                                                      ),
                                                      enabledBorder: OutlineInputBorder(
                                                        borderRadius: BorderRadius.circular(10),
                                                        borderSide: const BorderSide(color: AppColors.border),
                                                      ),
                                                      focusedBorder: OutlineInputBorder(
                                                        borderRadius: BorderRadius.circular(10),
                                                        borderSide: const BorderSide(color: AppColors.primary),
                                                      ),
                                                    ),
                                                  ),
                                                ],
                                              ),
                                            ),
                                          ],
                                        ),
                                        const SizedBox(height: 10),
                                        // Date & Category Row (Only category list from GET /api/cash-categories)
                                        Row(
                                          children: [
                                            // Date Picker
                                            Expanded(
                                              flex: 5,
                                              child: Column(
                                                crossAxisAlignment: CrossAxisAlignment.start,
                                                children: [
                                                  Text(
                                                    isDe ? 'Datum' : 'Date',
                                                    style: const TextStyle(
                                                      color: AppColors.textSecondary,
                                                      fontSize: 11,
                                                      fontWeight: FontWeight.w700,
                                                    ),
                                                  ),
                                                  const SizedBox(height: 4),
                                                  GestureDetector(
                                                    onTap: () async {
                                                      // Kassenbuch: only days of the chosen month, never after today.
                                                      final now = DateTime.now();
                                                      final today = DateTime(now.year, now.month, now.day);
                                                      final first = widget.month != null && widget.year != null
                                                          ? DateTime(widget.year!, widget.month!, 1)
                                                          : DateTime(2020);
                                                      final monthEnd = widget.month != null && widget.year != null
                                                          ? DateTime(widget.year!, widget.month! + 1, 0)
                                                          : today;
                                                      final last = monthEnd.isAfter(today) ? today : monthEnd;
                                                      if (first.isAfter(last)) {
                                                        ScaffoldMessenger.of(context).showSnackBar(
                                                          SnackBar(
                                                            content: Text(
                                                              isDe
                                                                  ? 'Dieser Monat liegt in der Zukunft – keine Kassenbuchung möglich.'
                                                                  : 'This month is in the future – no cash entry possible.',
                                                            ),
                                                          ),
                                                        );
                                                        return;
                                                      }
                                                      final initial = row.date.isBefore(first)
                                                          ? first
                                                          : (row.date.isAfter(last) ? last : row.date);
                                                      final picked = await showDatePicker(
                                                        context: context,
                                                        initialDate: initial,
                                                        firstDate: first,
                                                        lastDate: last,
                                                      );
                                                      if (picked != null) {
                                                        setState(() => row.date = picked);
                                                      }
                                                    },
                                                    child: Container(
                                                      padding: const EdgeInsets.symmetric(
                                                        horizontal: 12,
                                                        vertical: 11,
                                                      ),
                                                      decoration: BoxDecoration(
                                                        color: AppColors.background,
                                                        borderRadius: BorderRadius.circular(10),
                                                        border: Border.all(color: AppColors.border),
                                                      ),
                                                      child: Row(
                                                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                                        children: [
                                                          Text(
                                                            '${row.date.day.toString().padLeft(2, '0')}.${row.date.month.toString().padLeft(2, '0')}.${row.date.year}',
                                                            style: const TextStyle(
                                                              color: AppColors.textPrimary,
                                                              fontSize: 12.5,
                                                              fontWeight: FontWeight.w700,
                                                            ),
                                                          ),
                                                          const Icon(
                                                            Icons.calendar_today_rounded,
                                                            color: AppColors.textSecondary,
                                                            size: 14,
                                                          ),
                                                        ],
                                                      ),
                                                    ),
                                                  ),
                                                ],
                                              ),
                                            ),
                                            const SizedBox(width: 10),
                                            // Category Dropdown (strictly from GET /api/cash-categories, no account/BU or free category)
                                            Expanded(
                                              flex: 6,
                                              child: Column(
                                                crossAxisAlignment: CrossAxisAlignment.start,
                                                children: [
                                                  Text(
                                                    isDe ? 'Kategorie' : 'Category (For)',
                                                    style: const TextStyle(
                                                      color: AppColors.textSecondary,
                                                      fontSize: 11,
                                                      fontWeight: FontWeight.w700,
                                                    ),
                                                  ),
                                                  const SizedBox(height: 4),
                                                  Container(
                                                    padding: const EdgeInsets.symmetric(horizontal: 10),
                                                    decoration: BoxDecoration(
                                                      color: AppColors.background,
                                                      borderRadius: BorderRadius.circular(10),
                                                      border: Border.all(color: AppColors.border),
                                                    ),
                                                    child: DropdownButtonHideUnderline(
                                                      child: DropdownButton<String>(
                                                        value: categories.any((c) => c.key == row.category)
                                                            ? row.category
                                                            : (categories.isNotEmpty ? categories.first.key : null),
                                                        isExpanded: true,
                                                        dropdownColor: AppColors.surface,
                                                        style: const TextStyle(
                                                          color: AppColors.textPrimary,
                                                          fontSize: 12,
                                                          fontWeight: FontWeight.w700,
                                                        ),
                                                        items: categories.map((cat) {
                                                          return DropdownMenuItem<String>(
                                                            value: cat.key,
                                                            child: Text(
                                                              cat.label(isDe),
                                                              overflow: TextOverflow.ellipsis,
                                                              style: const TextStyle(color: AppColors.textPrimary),
                                                            ),
                                                          );
                                                        }).toList(),
                                                        onChanged: (val) {
                                                          if (val != null) {
                                                            setState(() => row.category = val);
                                                          }
                                                        },
                                                      ),
                                                    ),
                                                  ),
                                                ],
                                              ),
                                            ),
                                          ],
                                        ),
                                        const SizedBox(height: 10),
                                        // Text Field
                                        Column(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          children: [
                                            Text(
                                              isDe ? 'Buchungstext / Beschreibung' : 'Text / Description',
                                              style: const TextStyle(
                                                color: AppColors.textSecondary,
                                                fontSize: 11,
                                                fontWeight: FontWeight.w700,
                                              ),
                                            ),
                                            const SizedBox(height: 4),
                                            TextField(
                                              controller: row.textController,
                                              style: const TextStyle(color: AppColors.textPrimary, fontSize: 12.5),
                                              decoration: InputDecoration(
                                                hintText: isDe ? 'z. B. Tankbeleg' : 'e.g. fuel receipt',
                                                hintStyle: TextStyle(color: AppColors.textSecondary.withValues(alpha: 0.4)),
                                                filled: true,
                                                fillColor: AppColors.background,
                                                contentPadding: const EdgeInsets.symmetric(
                                                  horizontal: 12,
                                                  vertical: 10,
                                                ),
                                                border: OutlineInputBorder(
                                                  borderRadius: BorderRadius.circular(10),
                                                  borderSide: const BorderSide(color: AppColors.border),
                                                ),
                                                enabledBorder: OutlineInputBorder(
                                                  borderRadius: BorderRadius.circular(10),
                                                  borderSide: const BorderSide(color: AppColors.border),
                                                ),
                                                focusedBorder: OutlineInputBorder(
                                                  borderRadius: BorderRadius.circular(10),
                                                  borderSide: const BorderSide(color: AppColors.primary),
                                                ),
                                              ),
                                            ),
                                            const SizedBox(height: 10),
                                            OutlinedButton.icon(
                                              onPressed: _attachingRowIdx == index
                                                  ? null
                                                  : () => _attachReceiptToRow(index),
                                              style: OutlinedButton.styleFrom(
                                                foregroundColor: row.receiptFilename != null
                                                    ? AppColors.emeraldIcon
                                                    : AppColors.primary,
                                                side: BorderSide(
                                                  color: row.receiptFilename != null
                                                      ? AppColors.emeraldIcon
                                                      : AppColors.border,
                                                ),
                                                shape: RoundedRectangleBorder(
                                                  borderRadius: BorderRadius.circular(10),
                                                ),
                                                padding: const EdgeInsets.symmetric(
                                                  horizontal: 12,
                                                  vertical: 10,
                                                ),
                                              ),
                                              icon: _attachingRowIdx == index
                                                  ? const SizedBox(
                                                      width: 16,
                                                      height: 16,
                                                      child: CircularProgressIndicator(
                                                        strokeWidth: 2,
                                                        color: AppColors.primary,
                                                      ),
                                                    )
                                                  : Icon(
                                                      row.receiptFilename != null
                                                          ? Icons.check_circle_rounded
                                                          : Icons.attach_file_rounded,
                                                      size: 16,
                                                    ),
                                              label: Text(
                                                row.receiptFilename != null
                                                    ? '📎 ${row.receiptFilename}'
                                                    : (isDe
                                                        ? 'Kassenbon / PDF anhängen (optional)'
                                                        : 'Attach receipt / PDF (optional)'),
                                                overflow: TextOverflow.ellipsis,
                                                style: const TextStyle(
                                                  fontSize: 12,
                                                  fontWeight: FontWeight.w700,
                                                ),
                                              ),
                                            ),
                                          ],
                                        ),
                                      ],
                                    ),
                                  );
                                }),
                              ],
                            ),
                ),
                // Bottom Action Bar
                Container(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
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
                            padding: const EdgeInsets.symmetric(vertical: 13),
                            side: const BorderSide(color: AppColors.border),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                          ),
                          child: Text(
                            isDe ? 'Abbrechen' : 'Cancel',
                            style: const TextStyle(
                              color: AppColors.textPrimary,
                              fontWeight: FontWeight.w800,
                              fontSize: 13.5,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        flex: 2,
                        child: ElevatedButton(
                          onPressed: (_saving || _loadingCategories || _categories.isEmpty) ? null : _submitAll,
                          style: ElevatedButton.styleFrom(
                            backgroundColor: const Color(0xFF10B981),
                            foregroundColor: Colors.white,
                            elevation: 0,
                            padding: const EdgeInsets.symmetric(vertical: 13),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                          ),
                          child: _saving
                              ? const SizedBox(
                                  width: 20,
                                  height: 20,
                                  child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                                )
                              : Text(
                                  isDe ? 'Alle Zeilen hinzufügen' : 'Add all rows',
                                  style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 14),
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
      },
    );
  }
}
