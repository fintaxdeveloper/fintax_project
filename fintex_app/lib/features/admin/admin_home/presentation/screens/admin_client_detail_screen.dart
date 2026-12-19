import 'dart:io';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../services/api_service.dart';
import '../../../models/admin_dashboard_model.dart';
import '../../../models/client_dossier_model.dart';
import '../../../company_details/presentation/screens/company_details_screen.dart';
import '../../../contracts/presentation/screens/contracts_screen.dart';
import '../../../correspondence/presentation/screens/correspondence_screen.dart';
import '../../../bookkeeping/presentation/screens/bookkeeping_screen.dart';
import '../../../payroll/presentation/screens/payroll_screen.dart';
import '../../../settings/presentation/screens/settings_screen.dart';
import '../../../todos/presentation/screens/admin_client_todo_screen.dart';
import '../../../crm/presentation/screens/admin_crm_screen.dart';

class AdminClientDetailScreen extends StatefulWidget {
  final AdminClientItem client;
  final bool isDe;
  final ClientDossierModel? initialDossier;
  final String? highlightFieldKey;

  const AdminClientDetailScreen({
    super.key,
    required this.client,
    required this.isDe,
    this.initialDossier,
    this.highlightFieldKey,
  });

  @override
  State<AdminClientDetailScreen> createState() => _AdminClientDetailScreenState();
}

class _AdminClientDetailScreenState extends State<AdminClientDetailScreen> {
  final TextEditingController _commentController = TextEditingController();
  final Map<String, TextEditingController> _docValueControllers = {};

  late ClientDossierModel _dossier;
  String? _highlightedKey;
  bool _savingComment = false;
  String? _uploadingDocKey;

  static const Map<String, String> _linkedDocToTask = {
    'tax_number': 'obtain_tax_number',
    'bg': 'obtain_bg',
    'bg_pin': 'obtain_bg_pin',
    'company_number': 'obtain_company_number',
  };

  static const Map<String, String> _linkedTaskToDoc = {
    'obtain_tax_number': 'tax_number',
    'obtain_bg': 'bg',
    'obtain_bg_pin': 'bg_pin',
    'obtain_company_number': 'company_number',
  };

  static const List<_DocMeta> _docMetaList = [
    _DocMeta('id_copy', 'ID copy', 'Ausweiskopie', null),
    _DocMeta('register_extract', 'Register extract', 'Handelsregisterauszug', 'HRB'),
    _DocMeta('trade_registration', 'Trade registration', 'Gewerbeanmeldung', null),
    _DocMeta('tax_id', 'Tax ID', 'Steuer-ID', 'IdNr.'),
    _DocMeta('tax_number', 'Tax number', 'Steuernummer', 'StNr.'),
    _DocMeta('sv_number', 'SV number', 'SV-Nummer', 'SVN'),
    _DocMeta('iban', 'IBAN / bank', 'IBAN / Bank', 'IBAN'),
    _DocMeta('health_insurer', 'Health insurer', 'Krankenkasse', null),
    _DocMeta('bg', 'BG', 'BG', 'BG-Nr.'),
    _DocMeta('bg_pin', 'BG PIN', 'BG PIN', 'PIN'),
    _DocMeta('company_number', 'Company number', 'Betriebsnummer', 'AfA-Nr.'),
  ];

  static const List<_TaskMeta> _taskMetaList = [
    _TaskMeta('agenda', 'Master data in Agenda', 'Stammdaten in Agenda'),
    _TaskMeta('elster', 'Set up Elster', 'Elster einrichten'),
    _TaskMeta('trade_reg_internal', 'Trade registration (internal)', 'Gewerbeanmeldung (intern)'),
    _TaskMeta('tax_registration', 'Tax registration', 'Steuerliche Registrierung'),
    _TaskMeta('obtain_tax_number', 'Obtain tax number', 'Steuernummer besorgen'),
    _TaskMeta('obtain_bg', 'Obtain BG', 'BG besorgen'),
    _TaskMeta('obtain_bg_pin', 'Obtain BG PIN', 'BG PIN besorgen'),
    _TaskMeta('obtain_company_number', 'Obtain company number', 'Betriebsnummer besorgen'),
  ];

  @override
  void initState() {
    super.initState();
    _highlightedKey = widget.highlightFieldKey;
    _dossier = widget.initialDossier ?? _resolveFallbackDossier();
    _syncControllersFromDossier();
    _loadLiveDossier();
  }

  ClientDossierModel _resolveFallbackDossier() {
    final seed = ClientOverviewSummary.fallbackSeed().clients;
    final targetNo = widget.client.clientNumber.trim();
    final targetId = widget.client.id.trim();
    for (final c in seed) {
      if ((targetNo.isNotEmpty && c.clientNumber == targetNo) ||
          c.clientId == targetId ||
          c.name.toLowerCase() == widget.client.name.toLowerCase()) {
        return c;
      }
    }
    return seed.first;
  }

  void _syncControllersFromDossier() {
    _commentController.text = _dossier.comment;
    for (final meta in _docMetaList) {
      final ctrl = _docValueControllers.putIfAbsent(
        meta.key,
        () => TextEditingController(),
      );
      final val = _dossier.documents[meta.key]?.value ?? '';
      if (ctrl.text != val) {
        ctrl.text = val;
      }
    }
  }

  Future<void> _loadLiveDossier() async {
    final lookupId = _dossier.clientId.isNotEmpty
        ? _dossier.clientId
        : (widget.client.clientNumber.isNotEmpty
            ? widget.client.clientNumber
            : widget.client.id);
    if (lookupId.isEmpty) return;

    final live = await ApiService.getAdminClientDossier(lookupId);
    if (mounted && live != null) {
      setState(() {
        _dossier = live;
        _syncControllersFromDossier();
      });
    }
  }

  @override
  void dispose() {
    _commentController.dispose();
    for (final c in _docValueControllers.values) {
      c.dispose();
    }
    super.dispose();
  }

  String _initials(String name) {
    final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    if (parts.isEmpty) return 'FT';
    if (parts.length == 1) {
      return parts.first.substring(0, parts.first.length >= 2 ? 2 : 1).toUpperCase();
    }
    return '${parts[0][0]}${parts[1][0]}'.toUpperCase();
  }

  Future<void> _handleToggleDoc(String key, bool present) async {
    final isDe = widget.isDe;
    final doc = _dossier.documents[key];
    if (doc == null) return;

    // Rule: Unticking reverses only what the same source set
    if (!present && doc.origin == 'internal') {
      AppSnackbar.error(
        context,
        isDe
            ? 'Intern besorgt: Bitte über die interne Aufgabe deaktivieren.'
            : 'Obtained internally: untick the linked internal task to reverse.',
      );
      return;
    }

    // Optimistic local two-way linking update
    setState(() {
      if (present) {
        doc.present = true;
        doc.origin = 'client';
        final linkedTaskKey = _linkedDocToTask[key];
        if (linkedTaskKey != null && _dossier.internalTasks[linkedTaskKey] != null) {
          _dossier.internalTasks[linkedTaskKey]!.done = true;
          _dossier.internalTasks[linkedTaskKey]!.origin = 'client';
        }
        if (key == 'tax_number' && _dossier.internalTasks['tax_registration'] != null) {
          _dossier.internalTasks['tax_registration']!.done = true;
          _dossier.internalTasks['tax_registration']!.origin = 'client';
        }
      } else {
        final prevOrigin = doc.origin;
        doc.present = false;
        doc.origin = null;
        if (prevOrigin == 'client' || prevOrigin == 'manual' || prevOrigin == null) {
          final linkedTaskKey = _linkedDocToTask[key];
          if (linkedTaskKey != null &&
              _dossier.internalTasks[linkedTaskKey]?.origin == 'client') {
            _dossier.internalTasks[linkedTaskKey]!.done = false;
            _dossier.internalTasks[linkedTaskKey]!.origin = null;
          }
          if (key == 'tax_number' &&
              _dossier.internalTasks['tax_registration']?.origin == 'client') {
            _dossier.internalTasks['tax_registration']!.done = false;
            _dossier.internalTasks['tax_registration']!.origin = null;
          }
        }
      }
      _dossier.recomputeProgress();
    });

    final res = await ApiService.updateAdminClientDossier(_dossier.clientId, {
      'toggle_doc': {
        'key': key,
        'present': present,
        'source': 'client',
      },
    });
    if (mounted && res['ok'] == true && res['client'] is ClientDossierModel) {
      setState(() {
        _dossier = res['client'] as ClientDossierModel;
        _syncControllersFromDossier();
      });
    }
  }

  Future<void> _handleToggleTask(String key, bool done) async {
    final isDe = widget.isDe;
    final task = _dossier.internalTasks[key];
    if (task == null) return;

    if (!done && task.origin == 'client') {
      AppSnackbar.error(
        context,
        isDe
            ? 'Vom Mandanten geliefert (gesperrt).'
            : 'Locked as "from client" because the client delivered the document.',
      );
      return;
    }

    setState(() {
      if (done) {
        task.done = true;
        task.origin = 'internal';
        final linkedDocKey = _linkedTaskToDoc[key];
        if (linkedDocKey != null && _dossier.documents[linkedDocKey] != null) {
          if (!_dossier.documents[linkedDocKey]!.present) {
            _dossier.documents[linkedDocKey]!.present = true;
            _dossier.documents[linkedDocKey]!.origin = 'internal';
          }
        }
      } else {
        final prevOrigin = task.origin;
        task.done = false;
        task.origin = null;
        if (prevOrigin == 'internal') {
          final linkedDocKey = _linkedTaskToDoc[key];
          if (linkedDocKey != null &&
              _dossier.documents[linkedDocKey]?.origin == 'internal') {
            _dossier.documents[linkedDocKey]!.present = false;
            _dossier.documents[linkedDocKey]!.origin = null;
          }
        }
      }
      _dossier.recomputeProgress();
    });

    final res = await ApiService.updateAdminClientDossier(_dossier.clientId, {
      'toggle_task': {
        'key': key,
        'done': done,
      },
    });
    if (mounted && res['ok'] == true && res['client'] is ClientDossierModel) {
      setState(() {
        _dossier = res['client'] as ClientDossierModel;
        _syncControllersFromDossier();
      });
    }
  }

  Future<void> _handleSaveDocValue(String key, String value) async {
    setState(() {
      _dossier.documents[key]?.value = value;
      if (key == 'tax_number') _dossier.taxNumber = value;
    });
    final res = await ApiService.updateAdminClientDossier(_dossier.clientId, {
      'update_doc_value': {'key': key, 'value': value},
    });
    if (mounted && res['ok'] == true && res['client'] is ClientDossierModel) {
      setState(() {
        _dossier = res['client'] as ClientDossierModel;
      });
    }
  }

  Future<void> _handleStaffUploadDoc(String docKey, String fileSource) async {
    final isDe = widget.isDe;
    try {
      final result = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: const ['pdf', 'jpg', 'jpeg', 'png'],
        withData: true,
      );
      if (result == null || result.files.isEmpty) return;

      final picked = result.files.first;
      List<int>? bytes = picked.bytes;
      if ((bytes == null || bytes.isEmpty) && picked.path != null) {
        bytes = await File(picked.path!).readAsBytes();
      }
      if (bytes == null || bytes.isEmpty) return;

      setState(() => _uploadingDocKey = '${docKey}_$fileSource');
      final res = await ApiService.uploadAdminClientDossierDoc(
        clientId: _dossier.clientId,
        docKey: docKey,
        fileSource: fileSource,
        bytes: bytes,
        filename: picked.name,
      );
      if (!mounted) return;
      setState(() => _uploadingDocKey = null);

      if (res['ok'] == true && res['client'] is ClientDossierModel) {
        setState(() {
          _dossier = res['client'] as ClientDossierModel;
          _syncControllersFromDossier();
        });
        AppSnackbar.success(
          context,
          isDe
              ? '${picked.name} in 00_Stammdaten gespeichert'
              : '${picked.name} saved to 00_Stammdaten',
        );
      } else {
        // Offline optimistic fallback
        setState(() {
          final doc = _dossier.documents[docKey];
          if (doc != null) {
            doc.present = true;
            doc.filename = picked.name;
            doc.fileSource = fileSource;
            doc.origin = (fileSource == 'by_office' && _linkedDocToTask.containsKey(docKey))
                ? 'internal'
                : 'client';
          }
          _dossier.recomputeProgress();
        });
        AppSnackbar.success(
          context,
          isDe ? '${picked.name} angehängt' : '${picked.name} attached',
        );
      }
    } catch (e) {
      if (mounted) {
        setState(() => _uploadingDocKey = null);
        AppSnackbar.error(context, e.toString());
      }
    }
  }

  Future<void> _handleSaveComment() async {
    FocusScope.of(context).unfocus();
    setState(() => _savingComment = true);

    // Save any edited doc values alongside comment
    for (final entry in _docValueControllers.entries) {
      final currentVal = _dossier.documents[entry.key]?.value ?? '';
      if (entry.value.text.trim() != currentVal) {
        await ApiService.updateAdminClientDossier(_dossier.clientId, {
          'update_doc_value': {'key': entry.key, 'value': entry.value.text.trim()},
        });
      }
    }

    final res = await ApiService.updateAdminClientDossier(_dossier.clientId, {
      'comment': _commentController.text,
    });
    if (!mounted) return;
    setState(() {
      _savingComment = false;
      if (res['ok'] == true && res['client'] is ClientDossierModel) {
        _dossier = res['client'] as ClientDossierModel;
      } else {
        _dossier.comment = _commentController.text;
      }
    });
    AppSnackbar.success(
      context,
      widget.isDe ? 'Mandantenakte gespeichert' : 'Client dossier saved',
    );
  }

  Future<void> _handleArchiveToggle() async {
    final isDe = widget.isDe;
    final archive = _dossier.status == 'aktiv';
    final res = await ApiService.setAdminClientArchive(_dossier.clientId, archive);
    if (!mounted) return;
    if (res['ok'] == true) {
      if (res['client'] is ClientDossierModel) {
        setState(() {
          _dossier = res['client'] as ClientDossierModel;
        });
      } else {
        setState(() {
          _dossier.status = archive ? 'archiv' : 'aktiv';
        });
      }
      AppSnackbar.success(
        context,
        archive
            ? (isDe ? 'Mandant archiviert (_Archiv)' : 'Client moved to Archive (_Archiv)')
            : (isDe ? 'Mandant reaktiviert' : 'Client reactivated'),
      );
    } else {
      AppSnackbar.error(context, res['error']?.toString() ?? AppSnackbar.tr('Archive failed', 'Archivieren fehlgeschlagen'));
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDe = widget.isDe;
    final d = _dossier;
    final clientItem = d.toAdminClientItem();

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
        iconTheme: const IconThemeData(color: AppColors.textPrimary),
        title: Text(
          d.name,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            color: d.dunningFlagged ? const Color(0xFFB91C1C) : AppColors.textPrimary,
            fontSize: 18,
            fontWeight: FontWeight.w900,
          ),
        ),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 12),
            child: InkWell(
              onTap: () => _showModulesBottomSheet(context, clientItem),
              borderRadius: BorderRadius.circular(10),
              child: Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: AppColors.primaryLight,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: AppColors.primary.withValues(alpha: 0.2)),
                ),
                child: const Icon(Icons.grid_view_rounded, color: AppColors.primary, size: 20),
              ),
            ),
          ),
        ],
        bottom: const PreferredSize(
          preferredSize: Size.fromHeight(1),
          child: Divider(height: 1, color: AppColors.border),
        ),
      ),
      body: ListView(
        physics: const BouncingScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(14, 14, 14, 40),
        children: [
          // 1. Header + Dunning Alert + Fixed Action Bar + Admin Archive
          _buildTopClientCard(d, clientItem, isDe),
          const SizedBox(height: 14),

          // 2. 11 Documents Card (two-way linked)
          _buildDocumentsCard(d, isDe),
          const SizedBox(height: 14),

          // 3. 8 Internal Tasks Card (two-way linked)
          _buildInternalTasksCard(d, isDe),
          const SizedBox(height: 14),

          // 4. Contact, Tax Office & Info Cards
          _buildInfoGrid(d, isDe),
          const SizedBox(height: 14),

          // 5. Comment & Save Card
          _buildCommentCard(isDe),
        ],
      ),
    );
  }

  Widget _buildTopClientCard(
    ClientDossierModel d,
    AdminClientItem clientItem,
    bool isDe,
  ) {
    final pct = d.progress;
    final pctColor = pct == 100
        ? const Color(0xFF10B981)
        : pct == 0
            ? const Color(0xFFDC2626)
            : const Color(0xFFD97706);

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(
          color: d.dunningFlagged ? const Color(0xFFFCA5A5) : AppColors.border,
          width: d.dunningFlagged ? 1.4 : 1.0,
        ),
        boxShadow: const [
          BoxShadow(color: Color(0x080A4B4E), blurRadius: 12, offset: Offset(0, 4)),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Top row: Initials avatar + Name & badges + Progress %
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 46,
                height: 46,
                decoration: BoxDecoration(
                  color: d.dunningFlagged
                      ? const Color(0xFFFEE2E2)
                      : AppColors.emeraldBox,
                  borderRadius: BorderRadius.circular(13),
                  border: Border.all(
                    color: d.dunningFlagged
                        ? const Color(0xFFFCA5A5)
                        : AppColors.emeraldIcon.withValues(alpha: 0.25),
                  ),
                ),
                alignment: Alignment.center,
                child: Text(
                  _initials(d.name),
                  style: TextStyle(
                    color: d.dunningFlagged
                        ? const Color(0xFFB91C1C)
                        : AppColors.emeraldIcon,
                    fontSize: 16,
                    fontWeight: FontWeight.w900,
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      d.name,
                      style: TextStyle(
                        color: d.dunningFlagged
                            ? const Color(0xFFB91C1C)
                            : AppColors.textPrimary,
                        fontSize: 17,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: [
                        _tagBadge('KdNr ${d.clientNumber}', AppColors.background, AppColors.textSecondary),
                        _tagBadge(
                          d.status == 'aktiv'
                              ? (isDe ? 'Aktiv' : 'Active')
                              : (isDe ? 'Archiviert' : 'Archived'),
                          d.status == 'aktiv' ? AppColors.emeraldBox : AppColors.background,
                          d.status == 'aktiv' ? AppColors.emeraldIcon : AppColors.textTertiary,
                        ),
                        if (d.legalForm.isNotEmpty)
                          _tagBadge(d.legalForm, AppColors.blueBox, AppColors.blueIcon),
                        if (d.industry.isNotEmpty)
                          _tagBadge(d.industry, AppColors.orangeBox, AppColors.orangeIcon),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                decoration: BoxDecoration(
                  color: pctColor.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Text(
                  '$pct%',
                  style: TextStyle(
                    color: pctColor,
                    fontSize: 17,
                    fontWeight: FontWeight.w900,
                  ),
                ),
              ),
            ],
          ),

          // Red Dunning Banner ("⚠ Dunning: please clarify")
          if (d.dunningFlagged) ...[
            const SizedBox(height: 12),
            InkWell(
              onTap: () => Navigator.push(
                context,
                MaterialPageRoute(
                  builder: (_) => BookkeepingScreen(client: clientItem, isDe: isDe),
                ),
              ),
              borderRadius: BorderRadius.circular(12),
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                decoration: BoxDecoration(
                  color: const Color(0xFFFEF2F2),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: const Color(0xFFFCA5A5)),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.warning_amber_rounded, size: 17, color: Color(0xFFDC2626)),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        isDe
                            ? 'Mahnung bitte klären · ${d.overdueInvoicesCount} überfällig · ${d.openInvoicesAmount.toStringAsFixed(2)} € offen'
                            : 'Dunning: please clarify · ${d.overdueInvoicesCount} overdue invoice(s) · ${d.openInvoicesAmount.toStringAsFixed(2)} € open',
                        style: const TextStyle(
                          color: Color(0xFFB91C1C),
                          fontSize: 12,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],

          const SizedBox(height: 14),
          const Divider(height: 1, color: AppColors.borderLight),
          const SizedBox(height: 12),

          // Fixed-order Action Bar (Items from app + To-dos + Drive + Invoices + CRM)
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            physics: const BouncingScrollPhysics(),
            child: Row(
              children: [
                _modulePill(
                  label: isDe ? 'Stammdaten' : 'Company details',
                  count: '${d.companyDetailsCount.count}',
                  highlightColor: d.companyDetailsCount.urgent
                      ? const Color(0xFFDC2626)
                      : (d.companyDetailsCount.count > 0 ? const Color(0xFF0284C7) : null),
                  onTap: () => Navigator.push(
                    context,
                    MaterialPageRoute(builder: (_) => CompanyDetailsScreen(client: clientItem, isDe: isDe)),
                  ).then((_) => _loadLiveDossier()),
                ),
                _modulePill(
                  label: isDe ? 'Verträge' : 'Contracts',
                  count: '${d.contractsCount.count}',
                  highlightColor: d.contractsCount.count > 0 ? const Color(0xFF0284C7) : null,
                  onTap: () => Navigator.push(
                    context,
                    MaterialPageRoute(builder: (_) => ContractsScreen(client: clientItem, isDe: isDe)),
                  ),
                ),
                _modulePill(
                  label: isDe ? 'Korrespondenz' : 'Correspondence',
                  count: '${d.correspondenceCount.count}',
                  highlightColor: d.correspondenceCount.urgent
                      ? const Color(0xFFDC2626)
                      : (d.correspondenceCount.count > 0 ? const Color(0xFF0284C7) : null),
                  onTap: () => Navigator.push(
                    context,
                    MaterialPageRoute(builder: (_) => CorrespondenceScreen(client: clientItem, isDe: isDe)),
                  ),
                ),
                _modulePill(
                  label: isDe ? 'Buchhaltung' : 'Bookkeeping',
                  count: '${d.bookkeepingCount.count}',
                  highlightColor: d.bookkeepingCount.urgent
                      ? const Color(0xFFDC2626)
                      : (d.bookkeepingCount.count > 0 ? const Color(0xFF0284C7) : null),
                  onTap: () => Navigator.push(
                    context,
                    MaterialPageRoute(builder: (_) => BookkeepingScreen(client: clientItem, isDe: isDe)),
                  ),
                ),
                _modulePill(
                  label: isDe ? 'Lohn' : 'Payroll',
                  count: '${d.payrollCount.count}',
                  highlightColor: d.payrollCount.urgent
                      ? const Color(0xFFDC2626)
                      : (d.payrollCount.count > 0 ? const Color(0xFF0284C7) : null),
                  onTap: () => Navigator.push(
                    context,
                    MaterialPageRoute(builder: (_) => PayrollScreen(client: clientItem, isDe: isDe)),
                  ),
                ),
                _modulePill(
                  label: 'To-dos',
                  count: d.todosOverdueCount > 0
                      ? '${d.todosOverdueCount} ${isDe ? "überf." : "overdue"}'
                      : '${d.todosOpenCount}',
                  highlightColor: d.todosOverdueCount > 0
                      ? const Color(0xFFDC2626)
                      : (d.todosOpenCount > 0 ? const Color(0xFFD97706) : const Color(0xFF10B981)),
                  onTap: () => Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (_) => AdminClientTodoScreen(
                        clientId: d.clientId,
                        clientNumber: d.clientNumber,
                        clientName: d.name,
                        isDe: isDe,
                      ),
                    ),
                  ).then((_) => _loadLiveDossier()),
                ),
                _modulePill(
                  label: 'Google Drive ↗',
                  onTap: () {
                    AppSnackbar.success(
                      context,
                      isDe
                          ? 'Vault-Ordner: ${d.clientNumber}_${d.name}/00_Stammdaten'
                          : 'Vault folder: ${d.clientNumber}_${d.name}/00_Stammdaten',
                    );
                  },
                ),
                _modulePill(
                  label: isDe ? 'Rechnungen' : 'Invoices',
                  count: d.unpaidInvoicesCount > 0
                      ? '${d.unpaidInvoicesCount} · ${d.worstInvoiceStage}'
                      : '✓',
                  highlightColor: d.overdueInvoicesCount > 0
                      ? const Color(0xFFDC2626)
                      : (d.unpaidInvoicesCount > 0 ? const Color(0xFFD97706) : const Color(0xFF10B981)),
                  onTap: () => Navigator.push(
                    context,
                    MaterialPageRoute(builder: (_) => BookkeepingScreen(client: clientItem, isDe: isDe)),
                  ),
                ),
                _modulePill(
                  label: 'CRM',
                  count: '${d.crmOpenCount}',
                  highlightColor: d.crmOpenCount > 0 ? const Color(0xFF7C3AED) : null,
                  onTap: () => Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (_) => AdminCrmScreen(
                        initialClientId: d.clientId,
                        initialClientName: d.name,
                      ),
                    ),
                  ).then((_) => _loadLiveDossier()),
                ),
              ],
            ),
          ),

          const SizedBox(height: 10),
          Row(
            mainAxisAlignment: MainAxisAlignment.end,
            children: [
              InkWell(
                onTap: _handleArchiveToggle,
                borderRadius: BorderRadius.circular(10),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: AppColors.background,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.lock_outline_rounded, size: 13, color: Color(0xFFD97706)),
                      const SizedBox(width: 5),
                      Text(
                        d.status == 'aktiv'
                            ? (isDe ? 'Admin: Archivieren' : 'Admin: Archive')
                            : (isDe ? 'Admin: Reaktivieren' : 'Admin: Reactivate'),
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 11,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _tagBadge(String text, Color bg, Color fg) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(7),
        border: Border.all(color: fg.withValues(alpha: 0.2)),
      ),
      child: Text(
        text,
        style: TextStyle(
          color: fg,
          fontSize: 11,
          fontWeight: FontWeight.w800,
        ),
      ),
    );
  }

  Widget _modulePill({
    required String label,
    String? count,
    Color? highlightColor,
    required VoidCallback onTap,
  }) {
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(11),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
          decoration: BoxDecoration(
            color: AppColors.background,
            borderRadius: BorderRadius.circular(11),
            border: Border.all(color: AppColors.border),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                label,
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                ),
              ),
              if (count != null) ...[
                const SizedBox(width: 6),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
                  decoration: BoxDecoration(
                    color: highlightColor ?? AppColors.border,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    count,
                    style: TextStyle(
                      color: highlightColor != null ? Colors.white : AppColors.textSecondary,
                      fontSize: 10.5,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildDocumentsCard(ClientDossierModel d, bool isDe) {
    final presentCount = _docMetaList
        .where((m) => d.documents[m.key]?.present == true)
        .length;

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: AppColors.border),
        boxShadow: const [
          BoxShadow(color: Color(0x060A4B4E), blurRadius: 10, offset: Offset(0, 3)),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                isDe ? 'Unterlagen (11)' : 'Documents (11)',
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 16,
                  fontWeight: FontWeight.w900,
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                decoration: BoxDecoration(
                  color: AppColors.primaryLight,
                  borderRadius: BorderRadius.circular(9),
                ),
                child: Text(
                  '$presentCount / ${_docMetaList.length}',
                  style: const TextStyle(
                    color: AppColors.primary,
                    fontSize: 11.5,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          ...List.generate(_docMetaList.length, (i) {
            final meta = _docMetaList[i];
            final entry = d.documents[meta.key] ??
                DossierDocItem(key: meta.key, present: false);
            final isHighlighted = _highlightedKey == meta.key;

            return Column(
              children: [
                if (i > 0) const Divider(height: 18, color: AppColors.borderLight),
                Container(
                  padding: isHighlighted
                      ? const EdgeInsets.symmetric(horizontal: 8, vertical: 6)
                      : EdgeInsets.zero,
                  decoration: isHighlighted
                      ? BoxDecoration(
                          color: const Color(0xFFFEF3C7).withValues(alpha: 0.55),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: const Color(0xFFF59E0B)),
                        )
                      : null,
                  child: _buildDocumentRow(meta, entry, isDe),
                ),
              ],
            );
          }),
        ],
      ),
    );
  }

  String _formatFileSourceLabel(String src, bool isDe) {
    switch (src) {
      case 'from_app':
        return isDe ? 'aus App' : 'from app';
      case 'scan':
        return isDe ? 'Scan' : 'scan';
      case 'by_office':
        return isDe ? 'von Kanzlei' : 'by office';
      default:
        return isDe ? 'kein Dokument' : 'no document';
    }
  }

  Widget _buildDocumentRow(_DocMeta meta, DossierDocItem doc, bool isDe) {
    final isLinkedKey = _linkedDocToTask.containsKey(meta.key);
    final ctrl = _docValueControllers[meta.key]!;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Wrap(
                spacing: 6,
                runSpacing: 4,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text(
                    isDe ? meta.labelDe : meta.labelEn,
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 13.5,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  if (isLinkedKey && doc.present && doc.origin == 'client')
                    _originChip(
                      isDe ? 'vom Mandanten' : 'from client',
                      const Color(0xFFECFDF5),
                      const Color(0xFF059669),
                    ),
                  if (isLinkedKey && doc.present && doc.origin == 'internal')
                    _originChip(
                      isDe ? 'intern besorgt' : 'obtained internally',
                      const Color(0xFFEFF6FF),
                      const Color(0xFF2563EB),
                    ),
                ],
              ),
            ),
            Text(
              doc.present ? (isDe ? 'Vorhanden' : 'Present') : (isDe ? 'Fehlt' : 'Missing'),
              style: TextStyle(
                color: doc.present ? const Color(0xFF059669) : AppColors.textTertiary,
                fontSize: 11.5,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(width: 6),
            SizedBox(
              height: 28,
              child: Switch.adaptive(
                value: doc.present,
                activeTrackColor: const Color(0xFF10B981),
                onChanged: (val) => _handleToggleDoc(meta.key, val),
              ),
            ),
          ],
        ),
        const SizedBox(height: 6),
        Wrap(
          spacing: 8,
          runSpacing: 6,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            _uploadActionChip(
              icon: Icons.camera_alt_outlined,
              label: _uploadingDocKey == '${meta.key}_scan' ? '...' : 'Scan',
              bg: AppColors.background,
              fg: AppColors.textSecondary,
              onTap: () => _handleStaffUploadDoc(meta.key, 'scan'),
            ),
            _uploadActionChip(
              icon: Icons.attach_file_rounded,
              label: _uploadingDocKey == '${meta.key}_by_office'
                  ? '...'
                  : (isDe ? 'Kanzlei' : 'Office'),
              bg: AppColors.blueBox,
              fg: AppColors.blueIcon,
              onTap: () => _handleStaffUploadDoc(meta.key, 'by_office'),
            ),
            if (doc.present && doc.filename != null && doc.filename!.isNotEmpty)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                decoration: BoxDecoration(
                  color: AppColors.indigoBox,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: AppColors.indigoIcon.withValues(alpha: 0.2)),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.insert_drive_file_outlined, size: 13, color: AppColors.indigoIcon),
                    const SizedBox(width: 5),
                    Text(
                      doc.filename!,
                      style: const TextStyle(
                        color: AppColors.indigoIcon,
                        fontSize: 11.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ],
                ),
              ),
            if (doc.present)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                decoration: BoxDecoration(
                  color: AppColors.background,
                  borderRadius: BorderRadius.circular(6),
                  border: Border.all(color: AppColors.border),
                ),
                child: Text(
                  _formatFileSourceLabel(doc.fileSource, isDe),
                  style: const TextStyle(
                    color: AppColors.textSecondary,
                    fontSize: 10.5,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            if (meta.codeHint != null)
              SizedBox(
                width: 155,
                height: 32,
                child: TextField(
                  controller: ctrl,
                  onSubmitted: (v) => _handleSaveDocValue(meta.key, v.trim()),
                  style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700),
                  decoration: InputDecoration(
                    hintText: meta.codeHint,
                    hintStyle: const TextStyle(color: AppColors.textTertiary, fontSize: 11.5),
                    isDense: true,
                    contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                    filled: true,
                    fillColor: AppColors.background,
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(8),
                      borderSide: const BorderSide(color: AppColors.border),
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(8),
                      borderSide: const BorderSide(color: AppColors.border),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ],
    );
  }

  Widget _uploadActionChip({
    required IconData icon,
    required String label,
    required Color bg,
    required Color fg,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(7),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(7),
          border: Border.all(color: fg.withValues(alpha: 0.25)),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 12, color: fg),
            const SizedBox(width: 4),
            Text(
              label,
              style: TextStyle(
                color: fg,
                fontSize: 10.5,
                fontWeight: FontWeight.w800,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _originChip(String text, Color bg, Color fg) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(6),
        border: Border.all(color: fg.withValues(alpha: 0.25)),
      ),
      child: Text(
        text,
        style: TextStyle(
          color: fg,
          fontSize: 9.5,
          fontWeight: FontWeight.w800,
        ),
      ),
    );
  }

  Widget _buildInternalTasksCard(ClientDossierModel d, bool isDe) {
    final doneCount = _taskMetaList
        .where((m) => d.internalTasks[m.key]?.done == true)
        .length;

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: AppColors.border),
        boxShadow: const [
          BoxShadow(color: Color(0x060A4B4E), blurRadius: 10, offset: Offset(0, 3)),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                isDe ? 'Interne Aufgaben (8)' : 'Internal tasks (8)',
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 16,
                  fontWeight: FontWeight.w900,
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                decoration: BoxDecoration(
                  color: AppColors.emeraldBox,
                  borderRadius: BorderRadius.circular(9),
                ),
                child: Text(
                  '$doneCount / ${_taskMetaList.length}',
                  style: const TextStyle(
                    color: AppColors.emeraldIcon,
                    fontSize: 11.5,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          ...List.generate(_taskMetaList.length, (i) {
            final meta = _taskMetaList[i];
            final task = d.internalTasks[meta.key] ??
                DossierTaskItem(key: meta.key, done: false);
            final lockedFromClient = task.done && task.origin == 'client';
            final isHighlighted = _highlightedKey == meta.key;

            return Column(
              children: [
                if (i > 0) const Divider(height: 14, color: AppColors.borderLight),
                Container(
                  padding: isHighlighted
                      ? const EdgeInsets.symmetric(horizontal: 8, vertical: 4)
                      : EdgeInsets.zero,
                  decoration: isHighlighted
                      ? BoxDecoration(
                          color: const Color(0xFFFEF3C7).withValues(alpha: 0.55),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: const Color(0xFFF59E0B)),
                        )
                      : null,
                  child: Row(
                    children: [
                      Expanded(
                        child: Wrap(
                          spacing: 6,
                          runSpacing: 4,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            Text(
                              isDe ? meta.labelDe : meta.labelEn,
                              style: TextStyle(
                                color: task.done ? AppColors.textPrimary : AppColors.textSecondary,
                                fontSize: 13.5,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            if (lockedFromClient)
                              _originChip(
                                isDe ? 'vom Mandanten' : 'from client',
                                const Color(0xFFECFDF5),
                                const Color(0xFF059669),
                              ),
                          ],
                        ),
                      ),
                      Text(
                        task.done ? (isDe ? 'Erledigt' : 'Done') : (isDe ? 'Offen' : 'Open'),
                        style: TextStyle(
                          color: task.done ? const Color(0xFF059669) : AppColors.textTertiary,
                          fontSize: 11.5,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(width: 6),
                      SizedBox(
                        height: 28,
                        child: Switch.adaptive(
                          value: task.done,
                          activeTrackColor: lockedFromClient
                              ? const Color(0xFF6EE7B7)
                              : const Color(0xFF10B981),
                          onChanged: (val) => _handleToggleTask(meta.key, val),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            );
          }),
        ],
      ),
    );
  }

  Widget _buildInfoGrid(ClientDossierModel d, bool isDe) {
    return Column(
      children: [
        _infoBlockCard(
          icon: Icons.contact_mail_outlined,
          iconColor: AppColors.blueIcon,
          iconBg: AppColors.blueBox,
          title: isDe ? 'Kontakt' : 'Contact',
          lines: [
            if (d.street.isNotEmpty) d.street,
            if (d.zipCity.isNotEmpty) d.zipCity,
            if (d.email.isNotEmpty) d.email,
            if (d.phone.isNotEmpty) d.phone,
          ],
        ),
        const SizedBox(height: 10),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: _infoBlockCard(
                icon: Icons.account_balance_outlined,
                iconColor: AppColors.emeraldIcon,
                iconBg: AppColors.emeraldBox,
                title: isDe ? 'Finanzamt' : 'Tax office',
                lines: [
                  d.taxOffice.isNotEmpty ? 'Finanzamt ${d.taxOffice}' : '—',
                  d.taxNumber.isNotEmpty ? 'StNr ${d.taxNumber}' : (isDe ? 'StNr offen' : 'Tax no. open'),
                ],
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: _infoBlockCard(
                icon: Icons.info_outline_rounded,
                iconColor: AppColors.purpleIcon,
                iconBg: AppColors.purpleBox,
                title: 'Info',
                lines: [
                  '${isDe ? "Gegründet" : "Founded"}: ${d.foundedDate.isNotEmpty ? d.foundedDate : "—"}',
                  'Team: ${d.teamMember.isNotEmpty ? d.teamMember : "M. Niazi"}',
                ],
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _infoBlockCard({
    required IconData icon,
    required Color iconColor,
    required Color iconBg,
    required String title,
    required List<String> lines,
  }) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(6),
                decoration: BoxDecoration(
                  color: iconBg,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Icon(icon, size: 15, color: iconColor),
              ),
              const SizedBox(width: 8),
              Text(
                title,
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 13.5,
                  fontWeight: FontWeight.w900,
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          ...lines.map(
            (l) => Padding(
              padding: const EdgeInsets.only(bottom: 3),
              child: Text(
                l,
                style: const TextStyle(
                  color: AppColors.textSecondary,
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildCommentCard(bool isDe) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            isDe ? 'Kommentar' : 'Comment',
            style: const TextStyle(
              color: AppColors.textPrimary,
              fontSize: 14.5,
              fontWeight: FontWeight.w900,
            ),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _commentController,
            maxLines: 3,
            decoration: InputDecoration(
              hintText: isDe ? 'Interne Notiz hinzufügen...' : 'Add internal note...',
              hintStyle: const TextStyle(color: AppColors.textTertiary, fontSize: 13),
              filled: true,
              fillColor: AppColors.background,
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(14),
                borderSide: const BorderSide(color: AppColors.border),
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(14),
                borderSide: const BorderSide(color: AppColors.border),
              ),
            ),
          ),
          const SizedBox(height: 12),
          ElevatedButton(
            onPressed: _savingComment ? null : _handleSaveComment,
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFF10B981),
              foregroundColor: Colors.white,
              elevation: 0,
              padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 12),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            ),
            child: Text(
              _savingComment
                  ? '...'
                  : (isDe ? 'Speichern' : 'Save'),
              style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13.5),
            ),
          ),
        ],
      ),
    );
  }

  void _showModulesBottomSheet(BuildContext context, AdminClientItem client) {
    final isDe = widget.isDe;
    showModalBottomSheet(
      context: context,
      backgroundColor: AppColors.surface,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
      ),
      builder: (ctx) {
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
            child: SingleChildScrollView(
              physics: const BouncingScrollPhysics(),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Center(
                    child: Container(
                      width: 40,
                      height: 4,
                      decoration: BoxDecoration(
                        color: AppColors.borderStrong,
                        borderRadius: BorderRadius.circular(2),
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            isDe ? 'Mandanten-Module' : 'Client Modules',
                            style: const TextStyle(
                              color: AppColors.textPrimary,
                              fontSize: 18,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            client.name,
                            style: const TextStyle(
                              color: AppColors.textSecondary,
                              fontSize: 12.5,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                      ),
                      GestureDetector(
                        onTap: () => Navigator.pop(ctx),
                        child: Container(
                          padding: const EdgeInsets.all(6),
                          decoration: BoxDecoration(
                            color: AppColors.background,
                            shape: BoxShape.circle,
                            border: Border.all(color: AppColors.border),
                          ),
                          child: const Icon(Icons.close_rounded, color: AppColors.textSecondary, size: 18),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 18),
                  _moduleCard(
                    ctx,
                    icon: Icons.business_rounded,
                    color: const Color(0xFF0284C7),
                    title: isDe ? 'Unternehmensdetails' : 'Company details',
                    subtitle: isDe ? 'Stammdaten, Register & Steuern' : 'Master data, tax & register',
                    onTap: () {
                      Navigator.pop(ctx);
                      Navigator.push(
                        context,
                        MaterialPageRoute(builder: (_) => CompanyDetailsScreen(client: client, isDe: isDe)),
                      ).then((_) => _loadLiveDossier());
                    },
                  ),
                  const SizedBox(height: 10),
                  _moduleCard(
                    ctx,
                    icon: Icons.description_rounded,
                    color: const Color(0xFF7C3AED),
                    title: isDe ? 'Verträge' : 'Contracts',
                    subtitle: isDe ? 'Mandatsvertrag & Vereinbarungen' : 'Agreements & retainers',
                    onTap: () {
                      Navigator.pop(ctx);
                      Navigator.push(context, MaterialPageRoute(builder: (_) => ContractsScreen(client: client, isDe: isDe)));
                    },
                  ),
                  const SizedBox(height: 10),
                  _moduleCard(
                    ctx,
                    icon: Icons.mail_outline_rounded,
                    color: const Color(0xFFBE185D),
                    title: isDe ? 'Korrespondenz' : 'Correspondence',
                    subtitle: isDe ? 'Behördenbriefe & Bescheide' : 'Official letters & tax notices',
                    onTap: () {
                      Navigator.pop(ctx);
                      Navigator.push(context, MaterialPageRoute(builder: (_) => CorrespondenceScreen(client: client, isDe: isDe)));
                    },
                  ),
                  const SizedBox(height: 10),
                  _moduleCard(
                    ctx,
                    icon: Icons.account_balance_wallet_rounded,
                    color: const Color(0xFF166534),
                    title: isDe ? 'Buchhaltung' : 'Bookkeeping',
                    subtitle: isDe ? 'DATEV Fibu, Kasse & Banken' : 'DATEV Fibu, cash book & banks',
                    onTap: () {
                      Navigator.pop(ctx);
                      Navigator.push(context, MaterialPageRoute(builder: (_) => BookkeepingScreen(client: client, isDe: isDe)));
                    },
                  ),
                  const SizedBox(height: 10),
                  _moduleCard(
                    ctx,
                    icon: Icons.people_outline_rounded,
                    color: const Color(0xFFD97706),
                    title: isDe ? 'Lohn & Gehalt' : 'Payroll',
                    subtitle: isDe ? 'Mitarbeiter & Abrechnungen' : 'Employees & payroll runs',
                    onTap: () {
                      Navigator.pop(ctx);
                      Navigator.push(context, MaterialPageRoute(builder: (_) => PayrollScreen(client: client, isDe: isDe)));
                    },
                  ),
                  const SizedBox(height: 10),
                  _moduleCard(
                    ctx,
                    icon: Icons.settings_rounded,
                    color: const Color(0xFF4B5563),
                    title: isDe ? 'Einstellungen' : 'Settings',
                    subtitle: isDe ? 'Berechtigungen & Benachrichtigungen' : 'Permissions & notifications',
                    onTap: () {
                      Navigator.pop(ctx);
                      Navigator.push(context, MaterialPageRoute(builder: (_) => SettingsScreen(client: client, isDe: isDe)));
                    },
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _moduleCard(
    BuildContext context, {
    required IconData icon,
    required Color color,
    required String title,
    required String subtitle,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(16),
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: AppColors.background,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: AppColors.border),
        ),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: color.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Icon(icon, color: color, size: 20),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 14,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    style: const TextStyle(
                      color: AppColors.textSecondary,
                      fontSize: 11.5,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
            ),
            const Icon(Icons.arrow_forward_ios_rounded, size: 14, color: AppColors.textSecondary),
          ],
        ),
      ),
    );
  }
}

class _DocMeta {
  final String key;
  final String labelEn;
  final String labelDe;
  final String? codeHint;

  const _DocMeta(this.key, this.labelEn, this.labelDe, this.codeHint);
}

class _TaskMeta {
  final String key;
  final String labelEn;
  final String labelDe;

  const _TaskMeta(this.key, this.labelEn, this.labelDe);
}
