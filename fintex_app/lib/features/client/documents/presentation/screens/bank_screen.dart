import 'dart:io';
import 'dart:ui' show PathMetric;
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../models/document_item.dart';
import '../../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';
import '../../models/folder_config.dart';
import 'cash_screen.dart';

class _BankAccountSlot {
  final String? id;
  final String name;
  final String last4;
  final String? iban;
  String? uploadedFilename;

  _BankAccountSlot({
    this.id,
    required this.name,
    required this.last4,
    this.iban,
  });

  factory _BankAccountSlot.fromJson(Map<String, dynamic> json) {
    final ibanStr = (json['iban'] ?? '').toString().trim();
    final compact = (json['iban_compact'] ?? ibanStr).toString().replaceAll(
      RegExp(r'[^A-Za-z0-9]'),
      '',
    );
    final rawLast4 = (json['last4'] ?? '').toString().trim();
    final last4 = rawLast4.isNotEmpty
        ? rawLast4
        : (compact.length >= 4 ? compact.substring(compact.length - 4) : '0000');
    final name =
        (json['account_name'] ??
                json['label'] ??
                json['bank_name'] ??
                'Bank Account')
            .toString()
            .trim();
    return _BankAccountSlot(
      id: json['id']?.toString(),
      name: name.isEmpty ? 'Bank Account' : name,
      last4: last4,
      iban: ibanStr.isEmpty ? null : ibanStr,
    );
  }
}

/// Clean & Modern Light-mode Bank Submission Screen:
/// 1) Bank statements per account (PDF/CSV)
/// 2) Receipts for bank payments (Camera / Gallery / File) + note
class BankScreen extends StatefulWidget {
  final UserModel user;
  final int month; // 0-11
  final int year;
  final List<DocumentItem> initialDocs;

  const BankScreen({
    super.key,
    required this.user,
    required this.month,
    required this.year,
    this.initialDocs = const [],
  });

  @override
  State<BankScreen> createState() => _BankScreenState();
}

class _BankScreenState extends State<BankScreen> {
  static const _monthsEn = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  static const _monthsDe = [
    'Januar',
    'Februar',
    'März',
    'April',
    'Mai',
    'Juni',
    'Juli',
    'August',
    'September',
    'Oktober',
    'November',
    'Dezember',
  ];

  final ImagePicker _picker = ImagePicker();
  final TextEditingController _noteController = TextEditingController();

  late List<_BankAccountSlot> _accounts;
  final List<XFile> _queuedReceipts = [];
  List<DocumentItem> _docs = [];
  bool _uploading = false;

  @override
  void initState() {
    super.initState();
    _docs = List.of(widget.initialDocs);
    _accounts = [
      _BankAccountSlot(name: 'Sparkasse', last4: '4821'),
      _BankAccountSlot(name: 'Commerzbank', last4: '0337'),
    ];
    _syncStatementsFromDocs();
    _refreshAccounts();
    if (_docs.isEmpty) {
      _refreshDocs();
    }
  }

  Future<void> _refreshAccounts() async {
    final savedRows = await ApiService.fetchBankAccounts(
      clientId: widget.user.id,
    );
    if (!mounted || savedRows.isEmpty) return;

    final defaults = [
      _BankAccountSlot(name: 'Sparkasse', last4: '4821'),
      _BankAccountSlot(name: 'Commerzbank', last4: '0337'),
    ];
    final dbSlots = savedRows.map(_BankAccountSlot.fromJson).toList();
    final merged = <_BankAccountSlot>[];

    for (final def in defaults) {
      final override = dbSlots.where(
        (d) => d.last4.toLowerCase() == def.last4.toLowerCase(),
      );
      if (override.isEmpty) {
        merged.add(def);
      }
    }
    for (final dbSlot in dbSlots) {
      final exists = merged.any(
        (m) =>
            (dbSlot.id != null && m.id == dbSlot.id) ||
            (m.iban != null && dbSlot.iban != null && m.iban == dbSlot.iban),
      );
      if (!exists) {
        merged.add(dbSlot);
      }
    }

    setState(() {
      _accounts = merged;
      _syncStatementsFromDocs();
    });
  }

  @override
  void dispose() {
    _noteController.dispose();
    super.dispose();
  }

  Future<void> _refreshDocs() async {
    final all = await ApiService.fetchClientDocuments(clientId: widget.user.id);
    if (!mounted) return;
    final mm = (widget.month + 1).toString().padLeft(2, '0');
    final prefix = '${widget.year}-$mm';
    final dotSuffix = '.$mm.${widget.year}';
    final mmYyyyPrefix = '$mm${widget.year}_';
    final bank1200Prefix = '1200-bank-$mm';
    setState(() {
      _docs = all.where((d) {
        if (d.category != FolderConfig.financialAccounting.categoryKey) {
          return false;
        }
        final name = d.originalFilename.toLowerCase();
        final date = d.date.toLowerCase();
        return name.startsWith(prefix) ||
            name.startsWith(mmYyyyPrefix) ||
            name.startsWith(bank1200Prefix) ||
            date.startsWith(prefix) ||
            date.contains(dotSuffix);
      }).toList();
      _syncStatementsFromDocs();
    });
  }

  void _syncStatementsFromDocs() {
    final statements = _docs.where((d) {
      final lower = d.originalFilename.toLowerCase();
      return lower.contains('kontoauszug') || lower.contains('statement');
    }).toList();

    for (final acc in _accounts) {
      final match = statements.where((s) {
        final lower = s.originalFilename.toLowerCase();
        return lower.contains(acc.last4) ||
            lower.contains(acc.name.toLowerCase());
      }).toList();
      if (match.isNotEmpty) {
        acc.uploadedFilename = match.first.originalFilename;
      }
    }
  }

  List<DocumentItem> get _uploadedBankReceipts {
    return _docs.where((d) {
      final lower = d.originalFilename.toLowerCase();
      final isStatement =
          lower.contains('kontoauszug') || lower.contains('statement');
      final isCash =
          lower.contains('kasse') ||
          lower.contains('bar') ||
          lower.contains('cash') ||
          lower.contains('z-bon') ||
          lower.contains('z_bon');
      return !isStatement && !isCash;
    }).toList();
  }

  Future<void> _uploadStatementForAccount(_BankAccountSlot account) async {
    try {
      final result = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: ['pdf', 'csv'],
        withData: true,
      );
      if (result == null || result.files.isEmpty) return;

      final pf = result.files.first;
      var bytes = pf.bytes;
      if (bytes == null && pf.path != null && pf.path!.isNotEmpty) {
        bytes = await File(pf.path!).readAsBytes();
      }
      if (bytes == null) return;

      setState(() => _uploading = true);
      final mm = (widget.month + 1).toString().padLeft(2, '0');
      final ext = pf.name.toLowerCase().endsWith('.csv') ? 'csv' : 'pdf';
      final filename = pf.name.toLowerCase().contains('kontoauszug')
          ? pf.name
          : '1200-Bank-$mm Kontoauszug (${account.last4}).$ext';
      final res = await ApiService.uploadDocument(
        filename: filename,
        category: FolderConfig.financialAccounting.categoryKey,
        clientId: widget.user.id,
        bytes: bytes,
        subTypes: const ['Kontoauszug'],
        year: widget.year,
        month: widget.month + 1,
      );
      if (!mounted) return;
      setState(() => _uploading = false);

      if (res['success'] == true) {
        setState(() {
          account.uploadedFilename = pf.name;
        });
        AppSnackbar.success(
          context,
          Tr.currentLang == 'de'
              ? 'Kontoauszug hochgeladen'
              : 'Bank statement uploaded',
        );
        _refreshDocs();
      } else {
        AppSnackbar.error(context, Tr.get('uploadFailed'));
      }
    } catch (_) {
      if (mounted) {
        setState(() => _uploading = false);
        AppSnackbar.error(context, Tr.get('uploadFailed'));
      }
    }
  }

  Future<void> _addAccountDialog() async {
    final isDe = Tr.currentLang == 'de';
    final ibanCtrl = TextEditingController();
    final labelCtrl = TextEditingController();
    int selectedTab = 0;
    XFile? selectedCardPhoto;
    bool scanningCard = false;
    bool savingAccount = false;
    String? scanMessage;
    bool scanOk = false;
    String? formError;
    String detectedBankName = '';
    String detectedBic = '';

    Future<void> pickAndScanCard(
      ImageSource source,
      StateSetter setModalState,
    ) async {
      try {
        final photo = await _picker.pickImage(
          source: source,
          imageQuality: 90,
        );
        if (photo == null) return;

        setModalState(() {
          selectedTab = 1;
          selectedCardPhoto = photo;
          scanningCard = true;
          scanMessage = null;
          formError = null;
        });

        final bytes = await photo.readAsBytes();
        final res = await ApiService.scanBankCardImage(
          bytes: bytes,
          filename: photo.name,
        );

        final detectedIban = (res['iban'] ?? '').toString().trim();
        final detectedBank = (res['bank_name'] ?? '').toString().trim();
        final bic = (res['bic'] ?? '').toString().trim();

        setModalState(() {
          scanningCard = false;
          if (res['success'] == true && detectedIban.isNotEmpty) {
            ibanCtrl.text = detectedIban;
            if (labelCtrl.text.trim().isEmpty && detectedBank.isNotEmpty) {
              labelCtrl.text = detectedBank;
            }
            detectedBankName = detectedBank;
            detectedBic = bic;
            scanOk = true;
            scanMessage = isDe
                ? 'IBAN automatisch erkannt ✓'
                : 'IBAN detected automatically ✓';
          } else {
            if (detectedBank.isNotEmpty) {
              detectedBankName = detectedBank;
              if (labelCtrl.text.trim().isEmpty) {
                labelCtrl.text = detectedBank;
              }
            }
            scanOk = false;
            final apiErr = (res['error'] ?? '').toString().trim();
            scanMessage = apiErr.isNotEmpty
                ? apiErr
                : (isDe
                      ? 'IBAN konnte auf der Karte nicht klar erkannt werden. Bitte erneut versuchen oder manuell eingeben.'
                      : 'Could not read IBAN clearly from card. Please try another photo or enter it manually.');
          }
        });
      } catch (_) {
        setModalState(() {
          scanningCard = false;
          scanOk = false;
          scanMessage = isDe
              ? 'Kartenfoto konnte nicht verarbeitet werden.'
              : 'Could not process bank card image.';
        });
      }
    }

    final created = await showModalBottomSheet<_BankAccountSlot>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) => Padding(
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
                    Text(
                      isDe ? 'Konto hinzufügen' : 'Add account',
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 20,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                    GestureDetector(
                      onTap: savingAccount ? null : () => Navigator.pop(ctx),
                      child: Container(
                        padding: const EdgeInsets.all(6),
                        decoration: const BoxDecoration(
                          color: AppColors.background,
                          shape: BoxShape.circle,
                        ),
                        child: const Icon(
                          Icons.close_rounded,
                          color: AppColors.textSecondary,
                          size: 20,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 20),
                Row(
                  children: [
                    Expanded(
                      child: GestureDetector(
                        onTap: () => setModalState(() => selectedTab = 0),
                        child: Container(
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          decoration: BoxDecoration(
                            color: selectedTab == 0
                                ? AppColors.primaryLight
                                : AppColors.background,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(
                              color: selectedTab == 0
                                  ? AppColors.primary
                                  : AppColors.border,
                            ),
                          ),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Icon(
                                Icons.description_outlined,
                                color: selectedTab == 0
                                    ? AppColors.primary
                                    : AppColors.textSecondary,
                                size: 18,
                              ),
                              const SizedBox(width: 8),
                              Flexible(
                                child: Text(
                                  isDe ? 'IBAN eingeben' : 'Enter IBAN',
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    color: selectedTab == 0
                                        ? AppColors.primary
                                        : AppColors.textSecondary,
                                    fontSize: 13.5,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: GestureDetector(
                        onTap: () => setModalState(() => selectedTab = 1),
                        child: Container(
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          decoration: BoxDecoration(
                            color: selectedTab == 1
                                ? AppColors.primaryLight
                                : AppColors.background,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(
                              color: selectedTab == 1
                                  ? AppColors.primary
                                  : AppColors.border,
                            ),
                          ),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Icon(
                                Icons.camera_alt_outlined,
                                color: selectedTab == 1
                                    ? AppColors.primary
                                    : AppColors.textSecondary,
                                size: 18,
                              ),
                              const SizedBox(width: 8),
                              Flexible(
                                child: Text(
                                  isDe
                                      ? 'Karte fotografieren'
                                      : 'Photograph bank card',
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    color: selectedTab == 1
                                        ? AppColors.primary
                                        : AppColors.textSecondary,
                                    fontSize: 13.5,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
                if (selectedTab == 1) ...[
                  const SizedBox(height: 18),
                  CustomPaint(
                    painter: _DashedRectPainter(
                      color: AppColors.primary,
                      strokeWidth: 1.5,
                      dashWidth: 6,
                      dashSpace: 4,
                      radius: 16,
                    ),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 16,
                      ),
                      alignment: Alignment.center,
                      child: scanningCard
                          ? Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const SizedBox(
                                  width: 24,
                                  height: 24,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2.5,
                                  ),
                                ),
                                const SizedBox(height: 10),
                                Text(
                                  isDe
                                      ? 'Karte wird ausgelesen…'
                                      : 'Reading IBAN from card…',
                                  style: const TextStyle(
                                    color: AppColors.primary,
                                    fontSize: 13.5,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ],
                            )
                          : Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  selectedCardPhoto != null
                                      ? Icons.check_circle_rounded
                                      : Icons.credit_card_rounded,
                                  color: scanOk
                                      ? AppColors.greenIcon
                                      : AppColors.blueIcon,
                                  size: 28,
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  selectedCardPhoto != null
                                      ? selectedCardPhoto!.name
                                      : (isDe
                                            ? 'Kartenfoto aufnehmen oder auswählen'
                                            : 'Capture or choose bank card photo'),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    color: AppColors.blueIcon,
                                    fontSize: 13.5,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                                const SizedBox(height: 12),
                                Row(
                                  children: [
                                    Expanded(
                                      child: OutlinedButton.icon(
                                        onPressed: () => pickAndScanCard(
                                          ImageSource.camera,
                                          setModalState,
                                        ),
                                        icon: const Icon(
                                          Icons.camera_alt_rounded,
                                          size: 16,
                                        ),
                                        label: Text(
                                          isDe ? 'Kamera' : 'Camera',
                                          style: const TextStyle(
                                            fontSize: 12.5,
                                            fontWeight: FontWeight.w700,
                                          ),
                                        ),
                                        style: OutlinedButton.styleFrom(
                                          foregroundColor: AppColors.primary,
                                          side: const BorderSide(
                                            color: AppColors.primary,
                                          ),
                                          shape: RoundedRectangleBorder(
                                            borderRadius: BorderRadius.circular(
                                              12,
                                            ),
                                          ),
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 10),
                                    Expanded(
                                      child: OutlinedButton.icon(
                                        onPressed: () => pickAndScanCard(
                                          ImageSource.gallery,
                                          setModalState,
                                        ),
                                        icon: const Icon(
                                          Icons.photo_library_rounded,
                                          size: 16,
                                        ),
                                        label: Text(
                                          isDe ? 'Galerie' : 'Gallery',
                                          style: const TextStyle(
                                            fontSize: 12.5,
                                            fontWeight: FontWeight.w700,
                                          ),
                                        ),
                                        style: OutlinedButton.styleFrom(
                                          foregroundColor: AppColors.primary,
                                          side: const BorderSide(
                                            color: AppColors.primary,
                                          ),
                                          shape: RoundedRectangleBorder(
                                            borderRadius: BorderRadius.circular(
                                              12,
                                            ),
                                          ),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                    ),
                  ),
                  if (scanMessage != null) ...[
                    const SizedBox(height: 8),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: scanOk
                            ? AppColors.greenBox
                            : AppColors.warning.withValues(alpha: 0.12),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Text(
                        scanMessage!,
                        style: TextStyle(
                          color: scanOk ? AppColors.greenIcon : AppColors.warning,
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(height: 8),
                  Text(
                    isDe
                        ? 'Vorderseite Ihrer Debitkarte, auf der die IBAN aufgedruckt ist. Wir speichern die Kartennummer nicht.'
                        : 'Front of your debit card where the IBAN is printed. We do not store the card number.',
                    style: const TextStyle(
                      color: AppColors.textSecondary,
                      fontSize: 11.5,
                      height: 1.35,
                    ),
                  ),
                ],
                const SizedBox(height: 20),
                const Text(
                  'IBAN',
                  style: TextStyle(
                    color: AppColors.textPrimary,
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: ibanCtrl,
                  textCapitalization: TextCapitalization.characters,
                  style: const TextStyle(color: AppColors.textPrimary),
                  decoration: InputDecoration(
                    hintText: 'DE00 0000 0000 0000 0000 00',
                    hintStyle: TextStyle(
                      color: AppColors.textSecondary.withValues(alpha: 0.4),
                    ),
                    filled: true,
                    fillColor: AppColors.background,
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12),
                      borderSide: const BorderSide(color: AppColors.border),
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12),
                      borderSide: const BorderSide(color: AppColors.border),
                    ),
                    focusedBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12),
                      borderSide: const BorderSide(color: AppColors.primary),
                    ),
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  isDe
                      ? 'Auf Ihrem Kontoauszug oder in Ihrer Banking-App zu finden.'
                      : 'Shown on your bank statement or in your banking app.',
                  style: const TextStyle(
                    color: AppColors.textSecondary,
                    fontSize: 11.5,
                  ),
                ),
                const SizedBox(height: 16),
                Text(
                  isDe ? 'Bezeichnung (optional)' : 'Label (optional)',
                  style: const TextStyle(
                    color: AppColors.textPrimary,
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: labelCtrl,
                  style: const TextStyle(color: AppColors.textPrimary),
                  decoration: InputDecoration(
                    hintText: isDe
                        ? 'z. B. Geschäftskonto'
                        : 'e.g. business account',
                    hintStyle: TextStyle(
                      color: AppColors.textSecondary.withValues(alpha: 0.4),
                    ),
                    filled: true,
                    fillColor: AppColors.background,
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12),
                      borderSide: const BorderSide(color: AppColors.border),
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12),
                      borderSide: const BorderSide(color: AppColors.border),
                    ),
                    focusedBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12),
                      borderSide: const BorderSide(color: AppColors.primary),
                    ),
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  isDe
                      ? 'Die IBAN wird nur gespeichert, um Ihre Kontoauszüge korrekt zuzuordnen.'
                      : 'The IBAN is only stored to match your bank statements correctly.',
                  style: const TextStyle(
                    color: AppColors.textSecondary,
                    fontSize: 11.5,
                  ),
                ),
                if (formError != null) ...[
                  const SizedBox(height: 12),
                  Text(
                    formError!,
                    style: const TextStyle(
                      color: AppColors.error,
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
                const SizedBox(height: 24),
                SizedBox(
                  height: 52,
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.primary,
                      foregroundColor: AppColors.textOnPrimary,
                      elevation: 0,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                      ),
                    ),
                    onPressed: (savingAccount || scanningCard)
                        ? null
                        : () async {
                            final iban = ibanCtrl.text.trim();
                            final cleanIban = iban.replaceAll(
                              RegExp(r'[^A-Za-z0-9]'),
                              '',
                            );
                            if (cleanIban.length < 8) {
                              setModalState(() {
                                formError = isDe
                                    ? 'Bitte gültige IBAN eingeben oder Karte fotografieren.'
                                    : 'Please enter a valid IBAN or scan your bank card.';
                              });
                              return;
                            }

                            setModalState(() {
                              savingAccount = true;
                              formError = null;
                            });

                            final res = await ApiService.createBankAccount(
                              clientId: widget.user.id,
                              iban: iban,
                              label: labelCtrl.text.trim(),
                              bankName: detectedBankName,
                              bic: detectedBic,
                            );

                            if (!ctx.mounted) return;
                            if (res['success'] == true &&
                                res['account'] is Map<String, dynamic>) {
                              Navigator.pop(
                                ctx,
                                _BankAccountSlot.fromJson(
                                  res['account'] as Map<String, dynamic>,
                                ),
                              );
                            } else {
                              setModalState(() {
                                savingAccount = false;
                                formError =
                                    (res['error'] ??
                                            (isDe
                                                ? 'Konto konnte nicht gespeichert werden.'
                                                : 'Could not save bank account.'))
                                        .toString();
                              });
                            }
                          },
                    child: savingAccount
                        ? const SizedBox(
                            width: 22,
                            height: 22,
                            child: CircularProgressIndicator(
                              strokeWidth: 2.3,
                              color: AppColors.textOnPrimary,
                            ),
                          )
                        : Text(
                            isDe ? 'Konto hinzufügen' : 'Add account',
                            style: const TextStyle(
                              fontSize: 15.5,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );

    if (created != null && mounted) {
      setState(() {
        final idx = _accounts.indexWhere(
          (a) =>
              (created.id != null && a.id == created.id) ||
              a.last4.toLowerCase() == created.last4.toLowerCase(),
        );
        if (idx >= 0) {
          created.uploadedFilename ??= _accounts[idx].uploadedFilename;
          _accounts[idx] = created;
        } else {
          _accounts.add(created);
        }
        _syncStatementsFromDocs();
      });
      AppSnackbar.success(
        context,
        isDe ? 'Bankkonto gespeichert' : 'Bank account saved',
      );
    }
  }

  Future<void> _pickReceipts(String source) async {
    try {
      if (source == 'camera') {
        final photo = await _picker.pickImage(
          source: ImageSource.camera,
          imageQuality: 85,
        );
        if (photo != null) {
          setState(() => _queuedReceipts.add(photo));
        }
      } else if (source == 'gallery') {
        final picked = await _picker.pickMultiImage(imageQuality: 85);
        if (picked.isNotEmpty) {
          setState(() => _queuedReceipts.addAll(picked));
        }
      } else {
        final result = await FilePicker.platform.pickFiles(
          type: FileType.custom,
          allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png'],
          allowMultiple: true,
          withData: true,
        );
        if (result != null && result.files.isNotEmpty) {
          final added = <XFile>[];
          for (final pf in result.files) {
            if (pf.path != null && pf.path!.isNotEmpty) {
              added.add(XFile(pf.path!, name: pf.name));
            } else if (pf.bytes != null) {
              added.add(XFile.fromData(pf.bytes!, name: pf.name));
            }
          }
          if (added.isNotEmpty) {
            setState(() => _queuedReceipts.addAll(added));
          }
        }
      }
    } catch (_) {
      if (mounted) {
        AppSnackbar.error(
          context,
          Tr.currentLang == 'de'
              ? 'Dateien konnten nicht geöffnet werden.'
              : 'Could not open files.',
        );
      }
    }
  }

  Future<void> _submitReceipts() async {
    if (_queuedReceipts.isEmpty) {
      AppSnackbar.warning(
        context,
        Tr.currentLang == 'de'
            ? 'Bitte wählen Sie mindestens einen Beleg aus.'
            : 'Please select at least one receipt.',
      );
      return;
    }

    setState(() => _uploading = true);
    final mm = (widget.month + 1).toString().padLeft(2, '0');
    final prefix = '$mm${widget.year}_Bankbelege_';
    int uploaded = 0;
    int failed = 0;

    for (final file in _queuedReceipts) {
      final bytes = await file.readAsBytes();
      final cleanName = file.name.toLowerCase().contains('bankbeleg')
          ? file.name
          : '$prefix${file.name}';
      final res = await ApiService.uploadDocument(
        filename: cleanName,
        category: FolderConfig.financialAccounting.categoryKey,
        clientId: widget.user.id,
        bytes: bytes,
        notes: _noteController.text.trim(),
        subTypes: const ['Bankbelege'],
        year: widget.year,
        month: widget.month + 1,
      );
      if (res['success'] == true) {
        uploaded++;
      } else {
        failed++;
      }
    }

    if (!mounted) return;
    setState(() {
      _uploading = false;
      if (failed == 0) {
        _queuedReceipts.clear();
        _noteController.clear();
      }
    });

    if (failed == 0) {
      AppSnackbar.success(
        context,
        Tr.currentLang == 'de'
            ? '$uploaded Beleg(e) eingereicht'
            : '$uploaded receipt(s) submitted',
      );
      _refreshDocs();
    } else {
      AppSnackbar.error(context, Tr.get('uploadFailed'));
    }
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: Tr.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';
        final monthLabel =
            isDe ? _monthsDe[widget.month] : _monthsEn[widget.month];
        final uploadedReceipts = _uploadedBankReceipts;
        final totalPreviews = _queuedReceipts.length + uploadedReceipts.length;

        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: ListView(
              physics: const BouncingScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
              children: [
                _buildHeader(monthLabel, isDe),
                const SizedBox(height: 18),
                _buildStatementsCard(isDe),
                const SizedBox(height: 16),
                _buildReceiptsCard(isDe, totalPreviews, uploadedReceipts),
                const SizedBox(height: 18),
                Text(
                  isDe
                      ? 'Notiz für die Steuerkanzlei (optional)'
                      : 'Note for the tax office (optional)',
                  style: const TextStyle(
                    color: AppColors.textPrimary,
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _noteController,
                  maxLines: 2,
                  style: const TextStyle(
                    color: AppColors.textPrimary,
                    fontSize: 14,
                  ),
                  decoration: InputDecoration(
                    hintText: isDe
                        ? 'z. B. Zwei Belege gehören zur Reise nach München'
                        : 'e.g. Two receipts belong to the trip to Munich',
                    hintStyle: TextStyle(
                      color: AppColors.textSecondary.withValues(alpha: 0.65),
                      fontSize: 13.5,
                    ),
                    filled: true,
                    fillColor: AppColors.surface,
                    contentPadding: const EdgeInsets.all(14),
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
                if (_queuedReceipts.isNotEmpty) ...[
                  const SizedBox(height: 18),
                  SizedBox(
                    height: 52,
                    child: ElevatedButton(
                      onPressed: _uploading ? null : _submitReceipts,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: AppColors.primary,
                        foregroundColor: AppColors.textOnPrimary,
                        elevation: 0,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(16),
                        ),
                      ),
                      child: _uploading
                          ? const SizedBox(
                              width: 22,
                              height: 22,
                              child: CircularProgressIndicator(
                                strokeWidth: 2.3,
                                color: AppColors.textOnPrimary,
                              ),
                            )
                          : Text(
                              isDe
                                  ? '${_queuedReceipts.length} Beleg(e) einreichen'
                                  : 'Submit ${_queuedReceipts.length} receipt(s)',
                              style: const TextStyle(
                                fontSize: 15.5,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                    ),
                  ),
                ],
                const SizedBox(height: 18),
                SizedBox(
                  height: 54,
                  child: ElevatedButton(
                    onPressed: () {
                      AppSnackbar.success(
                        context,
                        isDe
                            ? 'Erfolgreich an Steuerkanzlei gesendet!'
                            : 'Successfully sent to tax office!',
                      );
                    },
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.primaryDark,
                      foregroundColor: AppColors.textOnPrimary,
                      elevation: 0,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                      ),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        const Icon(Icons.send_rounded, size: 20),
                        const SizedBox(width: 8),
                        Text(
                          isDe ? 'An Steuerkanzlei senden' : 'Send to Tax Office',
                          style: const TextStyle(
                            fontSize: 15.5,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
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

  Widget _buildHeader(String monthLabel, bool isDe) {
    return Row(
      children: [
        GestureDetector(
          onTap: () => Navigator.of(context).pop(),
          child: Container(
            width: 42,
            height: 42,
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(13),
              border: Border.all(color: AppColors.border),
              boxShadow: const [
                BoxShadow(
                  color: Color(0x0A0A4B4E),
                  blurRadius: 8,
                  offset: Offset(0, 2),
                ),
              ],
            ),
            child: const Icon(
              Icons.arrow_back_rounded,
              color: AppColors.textPrimary,
              size: 20,
            ),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Bank',
                style: TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 22,
                  fontWeight: FontWeight.w900,
                  letterSpacing: -0.4,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                '$monthLabel ${widget.year}',
                style: const TextStyle(
                  color: AppColors.textSecondary,
                  fontSize: 12.5,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
        ),
        Container(
          width: 42,
          height: 42,
          decoration: BoxDecoration(
            color: AppColors.blueBox,
            borderRadius: BorderRadius.circular(14),
          ),
          child: const Icon(
            Icons.account_balance_rounded,
            color: AppColors.blueIcon,
            size: 21,
          ),
        ),
      ],
    );
  }

  Widget _buildStatementsCard(bool isDe) {
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: AppColors.border),
        boxShadow: const [
          BoxShadow(
            color: Color(0x0C0A4B4E),
            blurRadius: 14,
            offset: Offset(0, 4),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const _StepCircle(number: '1'),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      isDe ? 'Kontoauszüge' : 'Bank statements',
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 16.5,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      isDe
                          ? 'PDF oder CSV aus dem Online-Banking, ein Auszug pro Konto'
                          : 'PDF or CSV from online banking, one statement per account',
                      style: const TextStyle(
                        color: AppColors.textSecondary,
                        fontSize: 12.5,
                        height: 1.35,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          for (final acc in _accounts) ...[
            _AccountRow(
              account: acc,
              isDe: isDe,
              onAction: () => _uploadStatementForAccount(acc),
            ),
            const SizedBox(height: 10),
          ],
          const SizedBox(height: 4),
          InkWell(
            onTap: _addAccountDialog,
            borderRadius: BorderRadius.circular(14),
            child: Container(
              height: 44,
              decoration: BoxDecoration(
                color: AppColors.primaryLight,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: const Color(0xFFC7E2E2)),
              ),
              child: Center(
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(
                      Icons.add_rounded,
                      color: AppColors.primary,
                      size: 18,
                    ),
                    const SizedBox(width: 6),
                    Text(
                      isDe ? 'Konto hinzufügen' : 'Add account',
                      style: const TextStyle(
                        color: AppColors.primary,
                        fontSize: 13.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildReceiptsCard(
    bool isDe,
    int totalPreviews,
    List<DocumentItem> uploadedReceipts,
  ) {
    final overflowCount = totalPreviews > 4 ? totalPreviews - 3 : 0;

    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: AppColors.border),
        boxShadow: const [
          BoxShadow(
            color: Color(0x0C0A4B4E),
            blurRadius: 14,
            offset: Offset(0, 4),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const _StepCircle(number: '2'),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      isDe
                          ? 'Belege für Bankzahlungen'
                          : 'Receipts for bank payments',
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 16.5,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      isDe
                          ? 'Rechnungen und Belege per Überweisung, Karte oder Lastschrift'
                          : 'Invoices and receipts paid by transfer, card or direct debit',
                      style: const TextStyle(
                        color: AppColors.textSecondary,
                        fontSize: 12.5,
                        height: 1.35,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Row(
            children: List.generate(4, (idx) {
              final isOverflowSlot = idx == 3 && overflowCount > 0;
              final hasQueued = idx < _queuedReceipts.length;
              final uploadedIdx = idx - _queuedReceipts.length;
              final hasUploaded =
                  !hasQueued &&
                  uploadedIdx >= 0 &&
                  uploadedIdx < uploadedReceipts.length;

              String? label;
              if (isOverflowSlot) {
                label = '+$overflowCount';
              } else if (hasQueued) {
                label = _queuedReceipts[idx].name;
              } else if (hasUploaded) {
                label = uploadedReceipts[uploadedIdx].originalFilename;
              } else if (totalPreviews == 0 && idx == 3) {
                label = '+1';
              }

              return Expanded(
                child: Padding(
                  padding: EdgeInsets.only(right: idx == 3 ? 0 : 8),
                  child: Container(
                    height: 80,
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF8FAFC),
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: label != null &&
                            (isOverflowSlot || (totalPreviews == 0 && idx == 3))
                        ? Center(
                            child: Text(
                              label,
                              style: const TextStyle(
                                color: AppColors.primary,
                                fontSize: 14,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          )
                        : Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            mainAxisAlignment: MainAxisAlignment.end,
                            children: [
                              if (label != null)
                                Expanded(
                                  child: Text(
                                    label,
                                    maxLines: 3,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                      color: AppColors.textSecondary,
                                      fontSize: 10.5,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                )
                              else ...[
                                Container(
                                  width: 32,
                                  height: 4,
                                  decoration: BoxDecoration(
                                    color: AppColors.border,
                                    borderRadius: BorderRadius.circular(2),
                                  ),
                                ),
                                const SizedBox(height: 5),
                                Container(
                                  width: 20,
                                  height: 4,
                                  decoration: BoxDecoration(
                                    color: AppColors.border,
                                    borderRadius: BorderRadius.circular(2),
                                  ),
                                ),
                              ],
                            ],
                          ),
                  ),
                ),
              );
            }),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: _QuickSourceButton(
                  icon: Icons.photo_camera_rounded,
                  label: isDe ? 'Kamera' : 'Camera',
                  onTap: () => _pickReceipts('camera'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _QuickSourceButton(
                  icon: Icons.photo_library_rounded,
                  label: isDe ? 'Galerie' : 'Gallery',
                  onTap: () => _pickReceipts('gallery'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _QuickSourceButton(
                  icon: Icons.description_rounded,
                  label: isDe ? 'Datei' : 'File',
                  onTap: () => _pickReceipts('file'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Wrap(
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Text(
                isDe
                    ? 'Bar bezahlt? Dann gehört der Beleg in '
                    : 'Paid in cash? Then the receipt belongs in ',
                style: const TextStyle(
                  color: AppColors.textSecondary,
                  fontSize: 12.5,
                ),
              ),
              GestureDetector(
                onTap: () {
                  Navigator.pushReplacement(
                    context,
                    MaterialPageRoute(
                      builder: (_) => CashScreen(
                        user: widget.user,
                        month: widget.month,
                        year: widget.year,
                      ),
                    ),
                  );
                },
                child: const Text(
                  'Kasse.',
                  style: TextStyle(
                    color: AppColors.emeraldIcon,
                    fontSize: 12.5,
                    fontWeight: FontWeight.w700,
                    decoration: TextDecoration.underline,
                    decorationColor: AppColors.emeraldIcon,
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _StepCircle extends StatelessWidget {
  final String number;
  const _StepCircle({required this.number});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 24,
      height: 24,
      decoration: const BoxDecoration(
        color: AppColors.primary,
        shape: BoxShape.circle,
      ),
      child: Center(
        child: Text(
          number,
          style: const TextStyle(
            color: AppColors.textOnPrimary,
            fontSize: 12.5,
            fontWeight: FontWeight.w800,
          ),
        ),
      ),
    );
  }
}

class _AccountRow extends StatelessWidget {
  final _BankAccountSlot account;
  final bool isDe;
  final VoidCallback onAction;

  const _AccountRow({
    required this.account,
    required this.isDe,
    required this.onAction,
  });

  @override
  Widget build(BuildContext context) {
    final isUploaded = account.uploadedFilename != null;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: const Color(0xFFF8FAFC),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(
              color: isUploaded ? AppColors.greenBox : AppColors.blueBox,
              borderRadius: BorderRadius.circular(11),
            ),
            child: Center(
              child: isUploaded
                  ? const Icon(
                      Icons.check_rounded,
                      color: AppColors.greenIcon,
                      size: 20,
                    )
                  : const Text(
                      'PDF',
                      style: TextStyle(
                        color: AppColors.blueIcon,
                        fontSize: 11,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${account.name} ··· ${account.last4}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: AppColors.textPrimary,
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  isUploaded
                      ? account.uploadedFilename!
                      : (isDe ? 'Noch nicht hochgeladen' : 'Not uploaded yet'),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: isUploaded
                        ? AppColors.textSecondary
                        : AppColors.warning,
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 10),
          ElevatedButton(
            onPressed: onAction,
            style: ElevatedButton.styleFrom(
              backgroundColor: isUploaded
                  ? const Color(0xFFE2E8F0)
                  : AppColors.primary,
              foregroundColor: isUploaded
                  ? AppColors.textPrimary
                  : AppColors.textOnPrimary,
              elevation: 0,
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(12),
              ),
            ),
            child: Text(
              isUploaded
                  ? (isDe ? 'Ersetzen' : 'Replace')
                  : (isDe ? 'Hochladen' : 'Upload'),
              style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
            ),
          ),
        ],
      ),
    );
  }
}

class _QuickSourceButton extends StatelessWidget {
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  const _QuickSourceButton({
    required this.icon,
    required this.label,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.blueBox,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, color: AppColors.blueIcon, size: 22),
              const SizedBox(height: 4),
              Text(
                label,
                style: const TextStyle(
                  color: AppColors.blueIcon,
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

class _DashedRectPainter extends CustomPainter {
  final Color color;
  final double strokeWidth;
  final double dashWidth;
  final double dashSpace;
  final double radius;

  _DashedRectPainter({
    required this.color,
    this.strokeWidth = 1.5,
    this.dashWidth = 6.0,
    this.dashSpace = 4.0,
    this.radius = 16.0,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = strokeWidth
      ..style = PaintingStyle.stroke;

    final RRect rrect = RRect.fromRectAndRadius(
      Rect.fromLTWH(0, 0, size.width, size.height),
      Radius.circular(radius),
    );

    final Path path = Path()..addRRect(rrect);
    for (final PathMetric metric in path.computeMetrics()) {
      double distance = 0.0;
      while (distance < metric.length) {
        final double len = dashWidth;
        canvas.drawPath(
          metric.extractPath(distance, distance + len),
          paint,
        );
        distance += dashWidth + dashSpace;
      }
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => true;
}
