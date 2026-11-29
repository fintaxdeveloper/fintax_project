import 'dart:convert';
import 'dart:io';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';
import '../../../../core/l10n/translations.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/app_snackbar.dart';
import '../../../../models/document_item.dart';
import '../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';
import '../widgets/cash_money_modal.dart';
import 'add_cash_entry_screen.dart';

class CashEntry {
  final String? id;
  final String title;
  final double amount;
  final bool isIncome;
  final DateTime createdAt;
  final String? category;
  final String? description;
  final bool? isGross;
  final String? vatRate;
  final String? receiptDocumentId;
  final String? receiptFilename;
  final String? skr03Account;
  final String? buCode;
  final bool needsReview;
  final String? exportStatus;

  CashEntry({
    this.id,
    required this.title,
    required this.amount,
    required this.isIncome,
    required this.createdAt,
    this.category,
    this.description,
    this.isGross,
    this.vatRate,
    this.receiptDocumentId,
    this.receiptFilename,
    this.skr03Account,
    this.buCode,
    this.needsReview = false,
    this.exportStatus,
  });

  factory CashEntry.fromJson(Map<String, dynamic> json) {
    final rawAmt = json['amount'];
    final amt = rawAmt is num
        ? rawAmt.toDouble()
        : (double.tryParse(rawAmt?.toString() ?? '0') ?? 0.0);
    return CashEntry(
      id: json['id']?.toString(),
      title: (json['title'] ?? '').toString(),
      amount: amt,
      isIncome: json['is_income'] ?? json['isIncome'] ?? false,
      createdAt: json['entry_date'] != null
          ? DateTime.tryParse(json['entry_date'].toString()) ?? DateTime.now()
          : (json['created_at'] != null
              ? DateTime.tryParse(json['created_at'].toString()) ?? DateTime.now()
              : DateTime.now()),
      category: json['category']?.toString(),
      description: json['description']?.toString(),
      isGross: json['is_gross'] ?? json['isGross'],
      vatRate: json['vat_rate']?.toString() ?? json['vatRate']?.toString(),
      receiptDocumentId: json['receipt_document_id']?.toString(),
      receiptFilename: json['receipt_filename']?.toString() ?? json['receiptFilename']?.toString(),
      skr03Account: json['skr03_account']?.toString(),
      buCode: json['bu_code']?.toString(),
      needsReview: json['needs_review'] == true,
      exportStatus: json['export_status']?.toString(),
    );
  }
}

class CashScreen extends StatefulWidget {
  final UserModel user;
  final int month; // 0-11
  final int year;
  final List<DocumentItem> initialDocs;

  const CashScreen({
    super.key,
    required this.user,
    required this.month,
    required this.year,
    this.initialDocs = const [],
  });

  @override
  State<CashScreen> createState() => _CashScreenState();
}

class _CashScreenState extends State<CashScreen> {
  final List<CashEntry> _entries = [];
  String _filter = 'all'; // 'all', 'income', 'expense'
  bool _exportLoading = false;
  bool _importingPdf = false;
  String? _importingFilename;
  double _openingBalance = 0.00;
  late int _activeMonthIndex; // 0-11
  late int _activeYear;

  static const _monthsDe = [
    'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
    'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'
  ];
  static const _monthsEn = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  @override
  void initState() {
    super.initState();
    _activeMonthIndex = widget.month.clamp(0, 11);
    _activeYear = widget.year;
    _refreshEntries();
  }

  Future<void> _refreshEntries() async {
    final results = await Future.wait([
      ApiService.fetchCashEntries(
        clientId: widget.user.id,
        month: _activeMonthIndex + 1,
        year: _activeYear,
      ),
      ApiService.fetchCashMonthSummary(
        clientId: widget.user.id,
        month: _activeMonthIndex + 1,
        year: _activeYear,
      ),
    ]);
    if (!mounted) return;
    final rows = results[0] as List<Map<String, dynamic>>;
    final summary = results[1] as Map<String, dynamic>?;

    final dbEntries = rows.map(CashEntry.fromJson).toList();
    final localOnly = _entries.where((e) => e.id == null).toList();
    setState(() {
      if (summary != null && summary['openingBalance'] is num) {
        _openingBalance = (summary['openingBalance'] as num).toDouble();
      }
      _entries
        ..clear()
        ..addAll(localOnly)
        ..addAll(dbEntries);
    });
  }

  Future<List<int>?> _readPlatformFileBytes(PlatformFile pf) async {
    if (pf.bytes != null && pf.bytes!.isNotEmpty) return pf.bytes!;
    if (pf.path != null && pf.path!.isNotEmpty) {
      try {
        final b = await File(pf.path!).readAsBytes();
        if (b.isNotEmpty) return b;
      } catch (_) {}
    }
    if (pf.readStream != null) {
      final chunks = <int>[];
      await for (final c in pf.readStream!) {
        chunks.addAll(c);
      }
      if (chunks.isNotEmpty) return chunks;
    }
    return null;
  }

  Future<void> _saveAndOpenZipFile(
    BuildContext ctx,
    String zipBase64,
    String zipFileName,
    bool isDe,
  ) async {
    try {
      final dir = await getApplicationDocumentsDirectory();
      final safeName = zipFileName.trim().isNotEmpty
          ? zipFileName.trim()
          : 'DATEV_Agenda_${_activeYear}_${(_activeMonthIndex + 1).toString().padLeft(2, '0')}.zip';
      final bytes = base64Decode(zipBase64);
      final file = File('${dir.path}/$safeName');
      await file.writeAsBytes(bytes, flush: true);
      if (ctx.mounted) {
        AppSnackbar.success(
          ctx,
          isDe
              ? 'Agenda ZIP gespeichert: $safeName'
              : 'Agenda ZIP saved: $safeName',
        );
      }
      await OpenFilex.open(file.path);
    } catch (e) {
      if (ctx.mounted) {
        AppSnackbar.error(ctx, 'ZIP save error: $e');
      }
    }
  }

  Future<void> _saveAndOpenCsvFile(
    BuildContext ctx,
    String csvContent,
    String fileName,
    bool isDe,
  ) async {
    try {
      final dir = await getApplicationDocumentsDirectory();
      final safeName = fileName.trim().isNotEmpty
          ? fileName.trim()
          : 'EXTF_Buchungen_Kasse_${_activeYear}_${(_activeMonthIndex + 1).toString().padLeft(2, '0')}.csv';
      final file = File('${dir.path}/$safeName');
      await file.writeAsString(csvContent, flush: true);
      if (ctx.mounted) {
        AppSnackbar.success(
          ctx,
          isDe
              ? 'Agenda CSV gespeichert: $safeName'
              : 'Agenda CSV saved: $safeName',
        );
      }
      await OpenFilex.open(file.path);
    } catch (e) {
      if (ctx.mounted) {
        AppSnackbar.error(ctx, 'CSV save error: $e');
      }
    }
  }

  Future<void> _uploadMonthlyPdf(bool isDe) async {
    try {
      final picked = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: ['pdf'],
        withData: true,
        withReadStream: true,
      );
      if (picked == null || picked.files.isEmpty) return;
      final pf = picked.files.first;
      final bytes = await _readPlatformFileBytes(pf);
      if (bytes == null || bytes.isEmpty) {
        if (mounted) {
          AppSnackbar.error(
            context,
            isDe
                ? 'PDF konnte nicht gelesen werden.'
                : 'Could not read selected PDF file.',
          );
        }
        return;
      }

      final cleanName = pf.name.trim().isNotEmpty
          ? pf.name.trim()
          : 'Monatsbelege_${DateTime.now().millisecondsSinceEpoch}.pdf';

      setState(() {
        _importingPdf = true;
        _importingFilename = cleanName;
      });

      final res = await ApiService.importMonthCashPdf(
        clientId: widget.user.id,
        bytes: bytes,
        filename: cleanName,
        month: _activeMonthIndex + 1,
        year: _activeYear,
      );

      if (!mounted) return;
      setState(() {
        _importingPdf = false;
        _importingFilename = null;
      });

      if (res['success'] == true) {
        final importedMonth = (res['month'] as num?)?.toInt();
        final importedYear = (res['year'] as num?)?.toInt();
        if (importedMonth != null &&
            importedMonth >= 1 &&
            importedMonth <= 12 &&
            importedYear != null &&
            importedYear >= 2018) {
          setState(() {
            _activeMonthIndex = importedMonth - 1;
            _activeYear = importedYear;
            _filter = 'all';
          });
        }
        await _refreshEntries();
        if (!mounted) return;

        final cashCnt = (res['importedCashCount'] as num?)?.toInt() ?? 0;
        final bankCnt = (res['importedBankCount'] as num?)?.toInt() ?? 0;
        final monthLbl = isDe
            ? _monthsDe[_activeMonthIndex]
            : _monthsEn[_activeMonthIndex];

        AppSnackbar.success(
          context,
          isDe
              ? 'OCR + Qwen fertig ($monthLbl $_activeYear): $cashCnt Kasse${bankCnt > 0 ? ' + $bankCnt Bank/Debitor' : ''} erkannt!'
              : 'OCR + Qwen done ($monthLbl $_activeYear): $cashCnt cash${bankCnt > 0 ? ' + $bankCnt bank/debitor' : ''} extracted!',
        );

        await _openAgendaExportSheet(isDe, monthLbl, preloadedRes: res);
      } else {
        AppSnackbar.error(
          context,
          (res['error'] ??
                  (isDe
                      ? 'Monats-PDF Import fehlgeschlagen.'
                      : 'Monthly PDF import failed.'))
              .toString(),
        );
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _importingPdf = false;
        _importingFilename = null;
      });
      AppSnackbar.error(context, 'Error: $e');
    }
  }

  Future<void> _editOpeningBalanceDialog(bool isDe) async {
    final ctrl = TextEditingController(text: _openingBalance.toStringAsFixed(2));
    final updated = await showDialog<double>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.surface,
        title: Text(
          isDe ? 'Anfangsbestand bearbeiten' : 'Edit opening balance',
          style: const TextStyle(color: AppColors.textPrimary, fontWeight: FontWeight.w800),
        ),
        content: TextField(
          controller: ctrl,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: InputDecoration(
            labelText: isDe ? 'Betrag (€)' : 'Amount (€)',
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(isDe ? 'Abbrechen' : 'Cancel'),
          ),
          ElevatedButton(
            onPressed: () {
              final cleaned = ctrl.text.trim().replaceAll(',', '.');
              final val = double.tryParse(cleaned);
              if (val != null) Navigator.pop(ctx, val);
            },
            style: ElevatedButton.styleFrom(backgroundColor: AppColors.primary, foregroundColor: Colors.white),
            child: Text(isDe ? 'Speichern' : 'Save'),
          ),
        ],
      ),
    );
    ctrl.dispose();
    if (updated == null || !mounted) return;
    final res = await ApiService.updateCashOpeningBalance(
      clientId: widget.user.id,
      month: _activeMonthIndex + 1,
      year: _activeYear,
      openingBalance: updated,
    );
    if (!mounted) return;
    if (res['success'] == true) {
      setState(() => _openingBalance = updated);
      AppSnackbar.success(context, isDe ? 'Anfangsbestand aktualisiert' : 'Opening balance updated');
    } else {
      AppSnackbar.error(context, (res['error'] ?? 'Error').toString());
    }
  }

  Future<void> _deleteEntry(CashEntry entry) async {
    setState(() {
      _entries.remove(entry);
    });
    if (entry.id != null && entry.id!.isNotEmpty) {
      await ApiService.deleteCashEntry(entry.id!, clientId: widget.user.id);
    }
  }

  Future<void> _openEntryDialog({
    required bool isIncome,
    String? initialCategory,
    String? initialAmount,
    String? initialDescription,
  }) async {
    final entry = await Navigator.push<CashEntry>(
      context,
      MaterialPageRoute(
        builder: (_) => AddCashEntryScreen(
          user: widget.user,
          isIncome: isIncome,
          month: _activeMonthIndex + 1,
          year: _activeYear,
          initialCategory: initialCategory,
          initialAmount: initialAmount,
          initialDescription: initialDescription,
        ),
      ),
    );

    if (entry != null && mounted) {
      setState(() {
        final exists = entry.id != null && _entries.any((e) => e.id == entry.id);
        if (!exists) {
          _entries.insert(0, entry);
        }
        _filter = isIncome ? 'income' : 'expense';
      });
    }
    if (mounted) {
      await _refreshEntries();
    }
  }

  Future<void> _openMoneyModal({
    required bool isIncome,
    String? initialCategory,
    String? initialAmount,
    String? initialDescription,
  }) async {
    final entry = await showCashMoneyModal(
      context: context,
      user: widget.user,
      isIncome: isIncome,
      month: _activeMonthIndex + 1,
      year: _activeYear,
      initialCategory: initialCategory,
      initialAmount: initialAmount,
      initialDescription: initialDescription,
    );

    if (entry != null && mounted) {
      setState(() {
        final exists = entry.id != null && _entries.any((e) => e.id == entry.id);
        if (!exists) {
          _entries.insert(0, entry);
        }
        _filter = isIncome ? 'income' : 'expense';
      });
    }
    if (mounted) {
      await _refreshEntries();
    }
  }

  Future<void> _openAgendaExportSheet(
    bool isDe,
    String monthLabel, {
    Map<String, dynamic>? preloadedRes,
  }) async {
    if (_entries.isEmpty && preloadedRes == null) {
      AppSnackbar.warning(
        context,
        isDe
            ? 'Bitte zuerst Einnahmen/Ausgaben erfassen oder Monats-PDF hochladen.'
            : 'Please add entries or upload a Monthly PDF first.',
      );
      return;
    }

    Map<String, dynamic> res;
    if (preloadedRes != null) {
      res = preloadedRes;
    } else {
      setState(() => _exportLoading = true);
      res = await ApiService.fetchCashBookAgendaPreview(
        clientId: widget.user.id,
        month: _activeMonthIndex + 1,
        year: _activeYear,
        openingBalance: _openingBalance,
      );
      if (!mounted) return;
      setState(() => _exportLoading = false);
    }

    Map<String, dynamic> summary;
    List<Map<String, dynamic>> previewRows;
    String csvContent = (res['csvContent'] ?? '').toString();
    String fileName = (res['fileName'] ?? '').toString();
    String zipBase64 = (res['zipBase64'] ?? '').toString();
    String zipFileName = (res['zipFileName'] ?? '').toString();

    if (res['success'] == true && res['summary'] is Map) {
      summary = Map<String, dynamic>.from(res['summary']);
      previewRows = (res['rows'] is List)
          ? (res['rows'] as List).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
          : [];
    } else {
      // Fallback local summary preview if offline / backend not updated
      double inc = 0;
      double exp = 0;
      double bal = _openingBalance;
      double minBal = bal;
      int reviewCnt = 0;
      final sorted = List.of(_entries)..sort((a, b) => a.createdAt.compareTo(b.createdAt));
      previewRows = [];
      for (int i = 0; i < sorted.length; i++) {
        final e = sorted[i];
        if (e.isIncome) {
          inc += e.amount;
          bal += e.amount;
        } else {
          exp += e.amount;
          bal -= e.amount;
        }
        if (bal < minBal) minBal = bal;
        if (e.needsReview) reviewCnt++;
        previewRows.add({
          'voucher': 'K-${101 + i}',
          'title': e.title,
          'amount': e.amount,
          'isIncome': e.isIncome,
          'skr03Account': e.skr03Account ?? (e.isIncome ? '8400' : '4900'),
          'buCode': e.buCode ?? '',
          'needsReview': e.needsReview,
        });
      }
      summary = {
        'count': previewRows.length,
        'totalIncome': inc,
        'totalExpense': exp,
        'openingBalance': _openingBalance,
        'closingBalance': bal,
        'minBalance': minBal,
        'hasNegativeCash': minBal < 0,
        'needsReviewCount': reviewCnt,
      };
    }

    bool submitting = false;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) {
          final hasNeg = summary['hasNegativeCash'] == true;
          final needsReview = (summary['needsReviewCount'] as num?)?.toInt() ?? 0;
          final totalInc = (summary['totalIncome'] as num?)?.toDouble() ?? 0.0;
          final totalExp = (summary['totalExpense'] as num?)?.toDouble() ?? 0.0;
          final closeBal = (summary['closingBalance'] as num?)?.toDouble() ?? _openingBalance;

          return Padding(
            padding: EdgeInsets.only(
              left: 20,
              right: 20,
              top: 20,
              bottom: MediaQuery.of(ctx).viewInsets.bottom + 24,
            ),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              isDe ? 'Agenda EXTF CSV Export' : 'Agenda EXTF CSV Export',
                              style: const TextStyle(
                                color: AppColors.textPrimary,
                                fontSize: 18,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                            Text(
                              '$monthLabel $_activeYear • ${previewRows.length} ${isDe ? 'Buchungen' : 'entries'}',
                              style: const TextStyle(
                                color: AppColors.textSecondary,
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ),
                      ),
                      GestureDetector(
                        onTap: () => Navigator.pop(ctx),
                        child: Container(
                          padding: const EdgeInsets.all(6),
                          decoration: const BoxDecoration(
                            color: AppColors.background,
                            shape: BoxShape.circle,
                          ),
                          child: const Icon(Icons.close_rounded, color: AppColors.textSecondary, size: 20),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: AppColors.background,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceAround,
                      children: [
                        _summaryItem(
                          label: isDe ? 'Einnahmen' : 'Income',
                          value: '+${totalInc.toStringAsFixed(2)} €',
                          color: const Color(0xFF10B981),
                        ),
                        _summaryItem(
                          label: isDe ? 'Ausgaben' : 'Expense',
                          value: '-${totalExp.toStringAsFixed(2)} €',
                          color: const Color(0xFFEF4444),
                        ),
                        _summaryItem(
                          label: isDe ? 'Endbestand' : 'Closing',
                          value: '${closeBal.toStringAsFixed(2)} €',
                          color: hasNeg ? AppColors.error : AppColors.primary,
                        ),
                      ],
                    ),
                  ),
                  if (hasNeg) ...[
                    const SizedBox(height: 10),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: AppColors.redBox,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Text(
                        isDe
                            ? 'Warnung: Kassenbestand fällt ins Minus! Bitte Einnahmen/Einlage ergänzen (GoBD).'
                            : 'Warning: Cash balance drops below 0 €! Please check entries before final DATEV/Agenda import.',
                        style: const TextStyle(color: AppColors.error, fontSize: 11.5, fontWeight: FontWeight.w700),
                      ),
                    ),
                  ],
                  if (needsReview > 0) ...[
                    const SizedBox(height: 10),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: AppColors.warning.withOpacity(0.12),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Text(
                        isDe
                            ? '$needsReview Buchung(en) mit "Weiß nicht" werden für die Kanzlei markiert.'
                            : '$needsReview "Don\'t know" entry/entries flagged for tax advisor review.',
                        style: const TextStyle(color: AppColors.warning, fontSize: 11.5, fontWeight: FontWeight.w700),
                      ),
                    ),
                  ],
                  const SizedBox(height: 12),
                  Container(
                    constraints: const BoxConstraints(maxHeight: 200),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: ListView.separated(
                      shrinkWrap: true,
                      itemCount: previewRows.length,
                      separatorBuilder: (_, __) => const Divider(height: 1, color: AppColors.borderLight),
                      itemBuilder: (_, idx) {
                        final r = previewRows[idx];
                        final inc = r['isIncome'] == true;
                        final amt = (r['amount'] as num?)?.toDouble() ?? 0.0;
                        final bu = (r['buCode'] ?? '').toString();
                        final acct = (r['skr03Account'] ?? '').toString();
                        final kto = (r['konto'] ?? '1000').toString();
                        return ListTile(
                          dense: true,
                          contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
                          title: Text(
                            '${r['voucher']} • ${r['title']}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: AppColors.textPrimary),
                          ),
                          subtitle: Text(
                            '$kto -> $acct${bu.isNotEmpty ? ' • BU $bu' : ''}${r['needsReview'] == true ? ' • Review' : ''}',
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w600,
                              color: r['needsReview'] == true ? AppColors.warning : AppColors.textSecondary,
                            ),
                          ),
                          trailing: Text(
                            '${inc ? '+' : '-'}${amt.toStringAsFixed(2)} €',
                            style: TextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w900,
                              color: inc ? const Color(0xFF10B981) : const Color(0xFFEF4444),
                            ),
                          ),
                        );
                      },
                    ),
                  ),
                  const SizedBox(height: 14),
                  if (zipBase64.isNotEmpty) ...[
                    SizedBox(
                      height: 46,
                      child: ElevatedButton.icon(
                        onPressed: () => _saveAndOpenZipFile(
                          ctx,
                          zipBase64,
                          zipFileName,
                          isDe,
                        ),
                        icon: const Icon(Icons.folder_zip_rounded, size: 18),
                        label: Text(
                          isDe
                              ? 'Agenda Komplett-ZIP herunterladen (3 CSVs)'
                              : 'Download Agenda Ready ZIP (3 CSVs)',
                          style: const TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFF0A4B4E),
                          foregroundColor: Colors.white,
                          elevation: 0,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14),
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                  ],
                  if (csvContent.isNotEmpty) ...[
                    SizedBox(
                      height: 46,
                      child: ElevatedButton.icon(
                        onPressed: () => _saveAndOpenCsvFile(
                          ctx,
                          csvContent,
                          fileName,
                          isDe,
                        ),
                        icon: const Icon(Icons.download_rounded, size: 18),
                        label: Text(
                          isDe
                              ? 'Agenda CSV herunterladen & öffnen'
                              : 'Download & Open Agenda CSV',
                          style: const TextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.primary,
                          foregroundColor: Colors.white,
                          elevation: 0,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14),
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    OutlinedButton.icon(
                      onPressed: () async {
                        await Clipboard.setData(ClipboardData(text: csvContent));
                        if (ctx.mounted) {
                          AppSnackbar.success(
                            ctx,
                            isDe
                                ? 'Agenda CSV in Zwischenablage kopiert!'
                                : 'Agenda CSV copied to clipboard!',
                          );
                        }
                      },
                      icon: const Icon(Icons.copy_rounded, size: 17),
                      label: Text(
                        fileName.isNotEmpty
                            ? (isDe ? 'CSV kopieren ($fileName)' : 'Copy CSV ($fileName)')
                            : (isDe ? 'Agenda CSV kopieren' : 'Copy Agenda CSV'),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700),
                      ),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: AppColors.primary,
                        padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 14),
                        side: const BorderSide(color: AppColors.border),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                    ),
                    const SizedBox(height: 10),
                  ],
                  SizedBox(
                    height: 50,
                    child: ElevatedButton.icon(
                      onPressed: submitting
                          ? null
                          : () async {
                              setModalState(() => submitting = true);
                              final submitRes = await ApiService.submitCashBookMonth(
                                clientId: widget.user.id,
                                month: _activeMonthIndex + 1,
                                year: _activeYear,
                                openingBalance: _openingBalance,
                              );
                              if (!ctx.mounted) return;
                              setModalState(() => submitting = false);

                              if (submitRes['success'] == true) {
                                final outCsv = (submitRes['csvContent'] ?? csvContent).toString();
                                final outName = (submitRes['fileName'] ?? fileName).toString();
                                Navigator.pop(ctx);
                                _refreshEntries();
                                if (outCsv.isNotEmpty && mounted) {
                                  await _saveAndOpenCsvFile(context, outCsv, outName, isDe);
                                } else if (mounted) {
                                  AppSnackbar.success(
                                    context,
                                    isDe
                                        ? 'Monat abgeschlossen & Agenda CSV erstellt!'
                                        : 'Month finalized & Agenda CSV generated!',
                                  );
                                }
                              } else {
                                AppSnackbar.error(
                                  ctx,
                                  (submitRes['error'] ??
                                          (isDe ? 'Übermittlung fehlgeschlagen.' : 'Submission failed.'))
                                      .toString(),
                                );
                              }
                            },
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF10B981),
                        foregroundColor: Colors.white,
                        elevation: 0,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                      ),
                      icon: submitting
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                            )
                          : const Icon(Icons.cloud_done_rounded, size: 19),
                      label: Text(
                        isDe ? 'Monat senden & Agenda CSV erstellen' : 'Submit Month & Generate Agenda CSV',
                        style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: Tr.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';
        final monthLabel = isDe ? _monthsDe[_activeMonthIndex] : _monthsEn[_activeMonthIndex];

        final incomeEntries = _entries.where((e) => e.isIncome).toList();
        final expenseEntries = _entries.where((e) => !e.isIncome).toList();

        final filteredEntries = _filter == 'income'
            ? incomeEntries
            : (_filter == 'expense' ? expenseEntries : _entries);

        double totalIncome = 0;
        double totalExpense = 0;
        for (var e in _entries) {
          if (e.isIncome) {
            totalIncome += e.amount;
          } else {
            totalExpense += e.amount;
          }
        }
        final double closingBalance = _openingBalance + totalIncome - totalExpense;
        double runningCheck = _openingBalance;
        double minRunningBalance = _openingBalance;
        final chronological = List.of(_entries)
          ..sort((a, b) => a.createdAt.compareTo(b.createdAt));
        for (final e in chronological) {
          runningCheck += e.isIncome ? e.amount : -e.amount;
          if (runningCheck < minRunningBalance) minRunningBalance = runningCheck;
        }
        final bool hasNegativeCash = minRunningBalance < -0.005;
        final double deficitAmount = hasNegativeCash ? (-minRunningBalance) : 0.0;

        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: Column(
              children: [
                // Compact Header
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  decoration: BoxDecoration(
                    color: AppColors.surface,
                    border: const Border(bottom: BorderSide(color: AppColors.borderLight)),
                  ),
                  child: Row(
                    children: [
                      GestureDetector(
                        onTap: () => Navigator.pop(context),
                        child: Container(
                          width: 36,
                          height: 36,
                          decoration: BoxDecoration(
                            color: AppColors.background,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: const Icon(Icons.arrow_back_rounded, color: AppColors.textPrimary, size: 18),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              isDe ? 'Kassenbuch' : 'Cash Book',
                              style: const TextStyle(
                                color: AppColors.textPrimary,
                                fontSize: 16,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                            Text(
                              '$monthLabel $_activeYear',
                              style: const TextStyle(
                                color: AppColors.textSecondary,
                                fontSize: 11,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                // Content
                Expanded(
                  child: RefreshIndicator(
                    onRefresh: _refreshEntries,
                    child: ListView(
                      physics: const AlwaysScrollableScrollPhysics(
                        parent: BouncingScrollPhysics(),
                      ),
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                      children: [
                        // Compact Summary Card
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceAround,
                            children: [
                              GestureDetector(
                                onTap: () => _editOpeningBalanceDialog(isDe),
                                child: _summaryItem(
                                  label: isDe ? 'Anfang ✎' : 'Opening ✎',
                                  value: '${_openingBalance.toStringAsFixed(2)} €',
                                  color: AppColors.textPrimary,
                                ),
                              ),
                              Container(width: 1, height: 20, color: AppColors.border),
                              _summaryItem(
                                label: isDe ? 'Einnahmen' : 'Income',
                                value: '+${totalIncome.toStringAsFixed(2)} €',
                                color: const Color(0xFF10B981),
                              ),
                              Container(width: 1, height: 20, color: AppColors.border),
                              _summaryItem(
                                label: isDe ? 'Ausgaben' : 'Expense',
                                value: '-${totalExpense.toStringAsFixed(2)} €',
                                color: const Color(0xFFEF4444),
                              ),
                              Container(width: 1, height: 20, color: AppColors.border),
                              _summaryItem(
                                label: isDe ? 'Bestand' : 'Balance',
                                value: '${closingBalance.toStringAsFixed(2)} €',
                                color: AppColors.primary,
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 10),
                        if (hasNegativeCash) ...[
                          Container(
                            padding: const EdgeInsets.all(14),
                            decoration: BoxDecoration(
                              color: const Color(0xFF7F1D1D),
                              borderRadius: BorderRadius.circular(14),
                              border: Border.all(color: const Color(0xFFEF4444)),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    const Icon(Icons.warning_amber_rounded, color: Color(0xFFFCA5A5), size: 20),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        isDe
                                            ? 'Kassenminus erkannt (${minRunningBalance.toStringAsFixed(2)} €)! Kasse darf laut GoBD nicht negativ sein.'
                                            : 'Negative cash balance (${minRunningBalance.toStringAsFixed(2)} €)! Cash cannot go negative (GoBD).',
                                        style: const TextStyle(
                                          color: Colors.white,
                                          fontSize: 12.5,
                                          fontWeight: FontWeight.w800,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 10),
                                Wrap(
                                  spacing: 8,
                                  runSpacing: 8,
                                  children: [
                                    ElevatedButton(
                                      onPressed: () => _openMoneyModal(
                                        isIncome: true,
                                        initialCategory: 'private_money_in',
                                        initialAmount: deficitAmount.toStringAsFixed(2),
                                        initialDescription: 'Privateinlage Kasse',
                                      ),
                                      style: ElevatedButton.styleFrom(
                                        backgroundColor: Colors.white,
                                        foregroundColor: const Color(0xFF7F1D1D),
                                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                        textStyle: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                                      ),
                                      child: Text(isDe ? '+ Privateinlage (1890)' : '+ Private money put in (1890)'),
                                    ),
                                    ElevatedButton(
                                      onPressed: () => _openMoneyModal(
                                        isIncome: true,
                                        initialCategory: 'cash_from_bank',
                                        initialAmount: deficitAmount.toStringAsFixed(2),
                                        initialDescription: 'Bankabhebung Kasse',
                                      ),
                                      style: ElevatedButton.styleFrom(
                                        backgroundColor: const Color(0xFF10B981),
                                        foregroundColor: Colors.white,
                                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                        textStyle: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800),
                                      ),
                                      child: Text(isDe ? '+ Bankabhebung (1360)' : '+ Cash from bank (1360)'),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(height: 10),
                        ],
                        // Upload Full-Month PDF (OCR + Ollama Qwen -> Agenda CSV)
                        GestureDetector(
                          onTap: _importingPdf ? null : () => _uploadMonthlyPdf(isDe),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                            decoration: BoxDecoration(
                              gradient: const LinearGradient(
                                colors: [Color(0xFF0A4B4E), Color(0xFF10787D)],
                                begin: Alignment.topLeft,
                                end: Alignment.bottomRight,
                              ),
                              borderRadius: BorderRadius.circular(12),
                              boxShadow: const [
                                BoxShadow(
                                  color: Color(0x220A4B4E),
                                  blurRadius: 8,
                                  offset: Offset(0, 3),
                                ),
                              ],
                            ),
                            child: Row(
                              children: [
                                Container(
                                  padding: const EdgeInsets.all(8),
                                  decoration: BoxDecoration(
                                    color: Colors.white.withValues(alpha: 0.2),
                                    borderRadius: BorderRadius.circular(8),
                                  ),
                                  child: _importingPdf
                                      ? const SizedBox(
                                          width: 18,
                                          height: 18,
                                          child: CircularProgressIndicator(
                                            strokeWidth: 2,
                                            color: Colors.white,
                                          ),
                                        )
                                      : const Icon(
                                          Icons.picture_as_pdf_rounded,
                                          color: Colors.white,
                                          size: 18,
                                        ),
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        _importingPdf
                                            ? (isDe
                                                ? 'OCR + Qwen KI liest ${_importingFilename ?? 'PDF'}...'
                                                : 'OCR + Qwen AI reading ${_importingFilename ?? 'PDF'}...')
                                            : (isDe
                                                ? 'Monats-PDF hochladen (OCR + Qwen KI)'
                                                : 'Upload Month PDF (OCR + Qwen AI)'),
                                        style: const TextStyle(
                                          color: Colors.white,
                                          fontSize: 13.5,
                                          fontWeight: FontWeight.w900,
                                        ),
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        _importingPdf
                                            ? (isDe
                                                ? 'Belege werden getrennt & Agenda CSV erstellt...'
                                                : 'Splitting pages & building Agenda Ready CSV...')
                                            : (isDe
                                                ? 'Gesamtes Monats-PDF → automatische Agenda EXTF CSV'
                                                : 'Full month PDF → automatic Agenda Ready CSV'),
                                        style: const TextStyle(
                                          color: Colors.white70,
                                          fontSize: 11,
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                const Icon(Icons.upload_file_rounded, color: Colors.white, size: 18),
                              ],
                            ),
                          ),
                        ),
                        const SizedBox(height: 10),
                        // Add from paper cash book button
                        GestureDetector(
                          onTap: () => _openEntryDialog(isIncome: false),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                            decoration: BoxDecoration(
                              color: const Color(0xFF10B981),
                              borderRadius: BorderRadius.circular(12),
                              boxShadow: const [
                                BoxShadow(
                                  color: Color(0x2210B981),
                                  blurRadius: 8,
                                  offset: Offset(0, 3),
                                ),
                              ],
                            ),
                            child: Row(
                              children: [
                                Container(
                                  padding: const EdgeInsets.all(8),
                                  decoration: BoxDecoration(
                                    color: Colors.white.withOpacity(0.2),
                                    borderRadius: BorderRadius.circular(8),
                                  ),
                                  child: const Icon(Icons.menu_book_rounded, color: Colors.white, size: 18),
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        isDe ? 'Aus Kassenbuch hinzufügen' : 'Add entries from paper cash book',
                                        style: const TextStyle(
                                          color: Colors.white,
                                          fontSize: 13.5,
                                          fontWeight: FontWeight.w900,
                                        ),
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        isDe ? 'Zeile für Zeile kopieren oder Seite fotografieren' : 'Copy line by line or photograph page',
                                        style: const TextStyle(
                                          color: Colors.white70,
                                          fontSize: 11,
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                const Icon(Icons.arrow_forward_ios_rounded, color: Colors.white, size: 14),
                              ],
                            ),
                          ),
                        ),
                        const SizedBox(height: 10),
                        // Compact Action Buttons
                        Row(
                          children: [
                            Expanded(
                              child: ElevatedButton.icon(
                                onPressed: () => _openMoneyModal(isIncome: true),
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: AppColors.emeraldBox,
                                  foregroundColor: AppColors.emeraldIcon,
                                  elevation: 0,
                                  padding: const EdgeInsets.symmetric(vertical: 8),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(10),
                                    side: BorderSide(color: AppColors.emeraldIcon.withOpacity(0.3)),
                                  ),
                                ),
                                icon: const Icon(Icons.add_circle_rounded, size: 15),
                                label: Text(
                                  isDe ? 'Einnahme' : 'Income',
                                  style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12),
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: ElevatedButton.icon(
                                onPressed: () => _openMoneyModal(isIncome: false),
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: AppColors.redBox,
                                  foregroundColor: AppColors.error,
                                  elevation: 0,
                                  padding: const EdgeInsets.symmetric(vertical: 8),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(10),
                                    side: BorderSide(color: AppColors.error.withOpacity(0.3)),
                                  ),
                                ),
                                icon: const Icon(Icons.remove_circle_rounded, size: 15),
                                label: Text(
                                  isDe ? 'Ausgabe' : 'Expense',
                                  style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12),
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                        // Compact Filter Tabs
                        Row(
                          children: [
                            _filterTab('all', isDe ? 'Alle (${_entries.length})' : 'All (${_entries.length})'),
                            const SizedBox(width: 6),
                            _filterTab('income', isDe ? 'Einnahmen (${incomeEntries.length})' : 'Income (${incomeEntries.length})'),
                            const SizedBox(width: 6),
                            _filterTab('expense', isDe ? 'Ausgaben (${expenseEntries.length})' : 'Expenses (${expenseEntries.length})'),
                          ],
                        ),
                        const SizedBox(height: 10),
                        // Compact Ledger Table
                        _CashLedgerTable(
                          entries: filteredEntries,
                          isDe: isDe,
                          monthLabel: monthLabel,
                          year: _activeYear,
                          openingBalance: _openingBalance,
                          onDelete: _deleteEntry,
                        ),
                        const SizedBox(height: 14),
                        // Month-End Agenda CSV & Submit CTA
                        SizedBox(
                          height: 48,
                          child: ElevatedButton.icon(
                            onPressed: _exportLoading ? null : () => _openAgendaExportSheet(isDe, monthLabel),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: AppColors.primaryDark,
                              foregroundColor: Colors.white,
                              elevation: 0,
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                            ),
                            icon: _exportLoading
                                ? const SizedBox(
                                    width: 18,
                                    height: 18,
                                    child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                                  )
                                : const Icon(Icons.table_view_rounded, size: 18),
                            label: Text(
                              isDe ? 'Monatsabschluss • Agenda CSV' : 'Month-End • Agenda CSV',
                              style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800),
                            ),
                          ),
                        ),
                        const SizedBox(height: 16),
                      ],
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

  Widget _summaryItem({required String label, required String value, required Color color}) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.center,
      children: [
        Text(
          label,
          style: const TextStyle(color: AppColors.textSecondary, fontSize: 9.5, fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 2),
        Text(
          value,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(color: color, fontSize: 11.5, fontWeight: FontWeight.w900),
        ),
      ],
    );
  }

  Widget _filterTab(String key, String label) {
    final active = _filter == key;
    return Expanded(
      child: GestureDetector(
        onTap: () => setState(() => _filter = key),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 7),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: active ? AppColors.primary : AppColors.surface,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: active ? AppColors.primary : AppColors.border),
          ),
          child: Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: active ? Colors.white : AppColors.textSecondary,
              fontSize: 11,
              fontWeight: FontWeight.w800,
            ),
          ),
        ),
      ),
    );
  }
}


class _CashLedgerTable extends StatelessWidget {
  final List<CashEntry> entries;
  final bool isDe;
  final String monthLabel;
  final int year;
  final double openingBalance;
  final Function(CashEntry) onDelete;

  const _CashLedgerTable({
    required this.entries,
    required this.isDe,
    required this.monthLabel,
    required this.year,
    required this.openingBalance,
    required this.onDelete,
  });

  String _formatAmount(double value) {
    final fixed = value.toStringAsFixed(2);
    return isDe ? fixed.replaceAll('.', ',') : fixed;
  }

  @override
  Widget build(BuildContext context) {
    final sorted = List.of(entries)..sort((a, b) => a.createdAt.compareTo(b.createdAt));

    double runningBalance = openingBalance;
    double totalIncome = 0;
    double totalExpense = 0;
    final shortMonth = monthLabel.length >= 3 ? monthLabel.substring(0, 3) : monthLabel;
    final pageNum = sorted.isNotEmpty
        ? sorted.first.createdAt.month.toString().padLeft(2, '0')
        : '01';
    final openingDateStr = sorted.isNotEmpty
        ? '01.${sorted.first.createdAt.month.toString().padLeft(2, '0')}.'
        : (isDe ? '01. $shortMonth' : '01 $shortMonth');

    final rows = <Widget>[];

    // Opening balance row
    rows.add(
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: AppColors.primary.withValues(alpha: 0.05),
          border: const Border(bottom: BorderSide(color: AppColors.borderLight)),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            SizedBox(
              width: 56,
              child: Text(
                openingDateStr,
                style: const TextStyle(
                  color: AppColors.textSecondary,
                  fontSize: 11.5,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
            Expanded(
              flex: 5,
              child: Text(
                isDe ? 'Anfangsbestand' : 'Opening balance',
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 12,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ),
            const Expanded(
              flex: 2,
              child: SizedBox.shrink(),
            ),
            const Expanded(
              flex: 2,
              child: SizedBox.shrink(),
            ),
            Expanded(
              flex: 2,
              child: Text(
                _formatAmount(runningBalance),
                textAlign: TextAlign.right,
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 12,
                  fontWeight: FontWeight.w900,
                ),
              ),
            ),
          ],
        ),
      ),
    );

    for (int i = 0; i < sorted.length; i++) {
      final e = sorted[i];
      if (e.isIncome) {
        totalIncome += e.amount;
        runningBalance += e.amount;
      } else {
        totalExpense += e.amount;
        runningBalance -= e.amount;
      }

      final dateStr =
          '${e.createdAt.day.toString().padLeft(2, '0')}.${e.createdAt.month.toString().padLeft(2, '0')}.';
      final voucher = 'K-${101 + i}';
      final skrTag = e.skr03Account != null && e.skr03Account!.isNotEmpty
          ? 'SKR03 ${e.skr03Account}${e.buCode != null && e.buCode!.isNotEmpty ? ' • BU ${e.buCode}' : ''}'
          : '';
      final isNegativeBalance = runningBalance < -0.005;

      rows.add(
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          decoration: BoxDecoration(
            color: i.isEven ? AppColors.surface : AppColors.background.withValues(alpha: 0.45),
            border: const Border(bottom: BorderSide(color: AppColors.borderLight)),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SizedBox(
                width: 56,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      dateStr,
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 11.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      voucher,
                      style: const TextStyle(
                        color: AppColors.textSecondary,
                        fontSize: 10,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
              Expanded(
                flex: 5,
                child: Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(
                            child: Text(
                              e.title,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                color: AppColors.textPrimary,
                                fontSize: 12,
                                fontWeight: FontWeight.w700,
                                height: 1.25,
                              ),
                            ),
                          ),
                          const SizedBox(width: 4),
                          GestureDetector(
                            onTap: () => onDelete(e),
                            child: Padding(
                              padding: const EdgeInsets.only(top: 1),
                              child: Icon(
                                Icons.delete_outline_rounded,
                                color: AppColors.error.withValues(alpha: 0.7),
                                size: 14,
                              ),
                            ),
                          ),
                        ],
                      ),
                      if ((e.category != null && e.category!.isNotEmpty) ||
                          skrTag.isNotEmpty ||
                          (e.receiptFilename != null && e.receiptFilename!.isNotEmpty)) ...[
                        const SizedBox(height: 4),
                        Wrap(
                          spacing: 6,
                          runSpacing: 3,
                          children: [
                            if (e.category != null && e.category!.isNotEmpty)
                              Text(
                                e.category!,
                                style: const TextStyle(
                                  color: AppColors.textSecondary,
                                  fontSize: 10,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            if (skrTag.isNotEmpty)
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                                decoration: BoxDecoration(
                                  color: e.needsReview
                                      ? AppColors.warningLight
                                      : AppColors.primary.withValues(alpha: 0.08),
                                  borderRadius: BorderRadius.circular(4),
                                ),
                                child: Text(
                                  skrTag,
                                  style: TextStyle(
                                    color: e.needsReview ? AppColors.warning : AppColors.primary,
                                    fontSize: 9.5,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                            if (e.receiptFilename != null && e.receiptFilename!.isNotEmpty)
                              Text(
                                '📎 ${e.receiptFilename!}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  color: AppColors.emeraldIcon,
                                  fontSize: 9.5,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              Expanded(
                flex: 2,
                child: Text(
                  e.isIncome ? _formatAmount(e.amount) : '',
                  textAlign: TextAlign.right,
                  style: const TextStyle(
                    color: Color(0xFF059669),
                    fontSize: 11.5,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
              Expanded(
                flex: 2,
                child: Text(
                  !e.isIncome ? _formatAmount(e.amount) : '',
                  textAlign: TextAlign.right,
                  style: const TextStyle(
                    color: Color(0xFFDC2626),
                    fontSize: 11.5,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
              Expanded(
                flex: 2,
                child: Text(
                  _formatAmount(runningBalance),
                  textAlign: TextAlign.right,
                  style: TextStyle(
                    color: isNegativeBalance ? AppColors.error : AppColors.textPrimary,
                    fontSize: 11.5,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
            ],
          ),
        ),
      );
    }

    final isClosingNegative = runningBalance < -0.005;

    // Totals row (Summen)
    rows.add(
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: AppColors.background,
          border: const Border(
            top: BorderSide(color: AppColors.border),
            bottom: BorderSide(color: AppColors.borderLight),
          ),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            const SizedBox(width: 56),
            Expanded(
              flex: 5,
              child: Text(
                isDe ? 'Summen' : 'Totals',
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 12,
                  fontWeight: FontWeight.w900,
                ),
              ),
            ),
            Expanded(
              flex: 2,
              child: Text(
                _formatAmount(totalIncome),
                textAlign: TextAlign.right,
                style: const TextStyle(
                  color: Color(0xFF059669),
                  fontSize: 12,
                  fontWeight: FontWeight.w900,
                ),
              ),
            ),
            Expanded(
              flex: 2,
              child: Text(
                _formatAmount(totalExpense),
                textAlign: TextAlign.right,
                style: const TextStyle(
                  color: Color(0xFFDC2626),
                  fontSize: 12,
                  fontWeight: FontWeight.w900,
                ),
              ),
            ),
            const Expanded(
              flex: 2,
              child: SizedBox.shrink(),
            ),
          ],
        ),
      ),
    );

    // Closing balance row (Endbestand)
    rows.add(
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
        decoration: BoxDecoration(
          color: isClosingNegative
              ? AppColors.redBox.withValues(alpha: 0.5)
              : AppColors.primary.withValues(alpha: 0.06),
          border: const Border(bottom: BorderSide(color: AppColors.border)),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            const SizedBox(width: 56),
            Expanded(
              flex: 7,
              child: Text(
                isDe ? 'Endbestand' : 'Closing Balance',
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 12.5,
                  fontWeight: FontWeight.w900,
                ),
              ),
            ),
            Expanded(
              flex: 4,
              child: Text(
                '${_formatAmount(runningBalance)} €',
                textAlign: TextAlign.right,
                style: TextStyle(
                  color: isClosingNegative ? AppColors.error : AppColors.primary,
                  fontSize: 13.5,
                  fontWeight: FontWeight.w900,
                ),
              ),
            ),
          ],
        ),
      ),
    );

    return Container(
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
        boxShadow: const [
          BoxShadow(color: Color(0x0A0A4B4E), blurRadius: 12, offset: Offset(0, 4)),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Top Kassenbuch document header
          Container(
            padding: const EdgeInsets.fromLTRB(14, 14, 14, 12),
            decoration: const BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
              border: Border(bottom: BorderSide(color: AppColors.borderLight)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    Text(
                      isDe ? 'Kassenbuch' : 'Cash Book',
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 17,
                        fontWeight: FontWeight.w900,
                        letterSpacing: -0.3,
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: AppColors.background,
                        borderRadius: BorderRadius.circular(6),
                        border: Border.all(color: AppColors.borderLight),
                      ),
                      child: Text(
                        isDe ? 'Blatt-Nr. $pageNum' : 'Sheet #$pageNum',
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 3),
                Text(
                  isDe
                      ? 'Hauptkasse • Monat: $monthLabel $year'
                      : 'Main Cash • Month: $monthLabel $year',
                  style: const TextStyle(
                    color: AppColors.textSecondary,
                    fontSize: 11.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),

          // Table 5-column header
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
            decoration: const BoxDecoration(
              color: AppColors.background,
              border: Border(bottom: BorderSide(color: AppColors.border)),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.center,
              children: [
                SizedBox(
                  width: 56,
                  child: Text(
                    isDe ? 'Datum\nBeleg' : 'Date\nVoucher',
                    style: const TextStyle(
                      color: AppColors.textSecondary,
                      fontSize: 10.5,
                      fontWeight: FontWeight.w800,
                      height: 1.25,
                    ),
                  ),
                ),
                Expanded(
                  flex: 5,
                  child: Text(
                    isDe ? 'Buchungstext' : 'Description',
                    style: const TextStyle(
                      color: AppColors.textSecondary,
                      fontSize: 10.5,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
                Expanded(
                  flex: 2,
                  child: Text(
                    isDe ? 'Einnahme\n€' : 'Receipts\n€',
                    textAlign: TextAlign.right,
                    style: const TextStyle(
                      color: AppColors.textSecondary,
                      fontSize: 10.5,
                      fontWeight: FontWeight.w800,
                      height: 1.25,
                    ),
                  ),
                ),
                Expanded(
                  flex: 2,
                  child: Text(
                    isDe ? 'Ausgabe\n€' : 'Payments\n€',
                    textAlign: TextAlign.right,
                    style: const TextStyle(
                      color: AppColors.textSecondary,
                      fontSize: 10.5,
                      fontWeight: FontWeight.w800,
                      height: 1.25,
                    ),
                  ),
                ),
                Expanded(
                  flex: 2,
                  child: Text(
                    isDe ? 'Bestand\n€' : 'Balance\n€',
                    textAlign: TextAlign.right,
                    style: const TextStyle(
                      color: AppColors.textSecondary,
                      fontSize: 10.5,
                      fontWeight: FontWeight.w800,
                      height: 1.25,
                    ),
                  ),
                ),
              ],
            ),
          ),

          ...rows,

          // Signature footer (Kassenführer / Geprüft)
          Container(
            padding: const EdgeInsets.fromLTRB(14, 18, 14, 14),
            decoration: const BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.vertical(bottom: Radius.circular(16)),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(height: 1, color: AppColors.border),
                      const SizedBox(height: 6),
                      Text(
                        isDe ? 'Kassenführer (Unterschrift)' : 'Cashier (Signature)',
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 10,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(height: 1, color: AppColors.border),
                      const SizedBox(height: 6),
                      Text(
                        isDe ? 'Geprüft (Geschäftsführung)' : 'Approved (Management)',
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 10,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
