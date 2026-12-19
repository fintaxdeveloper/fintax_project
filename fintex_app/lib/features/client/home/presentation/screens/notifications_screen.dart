import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_loading_widget.dart';
import '../../../../../core/widgets/empty_state.dart';
import '../../../../../models/document_item.dart';
import '../../../../../models/todo_task.dart';
import '../../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';
import '../../../master_records/presentation/screens/master_records_screen.dart';
import '../../../contracts/presentation/screens/contracts_screen.dart';
import '../../../payroll/presentation/screens/payroll_screen.dart';
import '../../models/app_notification.dart';
import '../widgets/notification_filter_bar.dart';
import '../widgets/notification_tile.dart';

class NotificationsScreen extends StatefulWidget {
  final UserModel user;
  const NotificationsScreen({super.key, required this.user});

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  static const _filterKeys = [
    'filterAll',
    'filterUnread',
    'filterDocuments',
    'filterDeadlines',
    'filterMessages',
  ];

  final List<AppNotification> _items = [];

  /// Ids the client swiped away. Saved on the phone so they stay deleted after reload.
  final Set<String> _dismissedIds = {};

  Future<File> _dismissedFile() async {
    final dir = await getApplicationDocumentsDirectory();
    final safeId = widget.user.id.replaceAll(RegExp(r'[^A-Za-z0-9_-]'), '_');
    return File('${dir.path}/dismissed_notifications_$safeId.json');
  }

  Future<void> _loadDismissed() async {
    try {
      final f = await _dismissedFile();
      if (await f.exists()) {
        final decoded = jsonDecode(await f.readAsString());
        if (decoded is List) {
          _dismissedIds
            ..clear()
            ..addAll(decoded.map((e) => e.toString()));
        }
      }
    } catch (_) {}
  }

  Future<void> _saveDismissed() async {
    try {
      final f = await _dismissedFile();
      // keep the file small: only the latest 500 ids
      final list = _dismissedIds.toList();
      final trimmed = list.length > 500 ? list.sublist(list.length - 500) : list;
      await f.writeAsString(jsonEncode(trimmed));
    } catch (_) {}
  }
  bool _loading = true;
  int _filter = 0;

  @override
  void initState() {
    super.initState();
    _loadNotifications();
  }

  Future<void> _loadNotifications() async {
    setState(() => _loading = true);
    await _loadDismissed();
    final results = await Future.wait([
      ApiService.fetchClientDocuments(clientId: widget.user.id),
      ApiService.fetchTasks(clientId: widget.user.id),
      ApiService.fetchCorrespondence(),
      ApiService.fetchCompanyDetailsQuery(clientId: widget.user.id),
      ApiService.fetchContractQueries(clientId: widget.user.id),
      ApiService.fetchPayrollQueries(clientId: widget.user.id),
    ]);
    if (!mounted) return;

    final docs = results[0] as List<DocumentItem>;
    final tasks = results[1] as List<TodoTask>;
    final letters = results[2] as List<Map<String, dynamic>>;
    final companyQuery = results[3] as Map<String, dynamic>?;
    final contractQueries = results[4] as List<Map<String, dynamic>>;
    final payrollQueries = results[5] as List<Map<String, dynamic>>;

    final built = <AppNotification>[];

    // Question from FinTax about the company details → tap opens the company details page
    if (companyQuery != null) {
      final msg = (companyQuery['message'] ?? '').toString();
      DateTime askedAt;
      try {
        askedAt = DateTime.parse((companyQuery['asked_at'] ?? '').toString()).toLocal();
      } catch (_) {
        askedAt = DateTime.now();
      }
      built.add(AppNotification(
        id: 'company_query_${askedAt.millisecondsSinceEpoch}',
        type: NotificationType.message,
        titleEn: 'Question from FinTax – Company details',
        titleDe: 'Rückfrage von FinTax – Unternehmensdaten',
        bodyEn: msg,
        bodyDe: msg,
        time: askedAt,
        isRead: false,
        target: AppNotification.targetCompanyDetails,
      ));
    }

    // Questions from FinTax about contracts → tap opens the contracts page
    for (final q in contractQueries) {
      DateTime askedAt;
      try {
        askedAt = DateTime.parse((q['asked_at'] ?? '').toString()).toLocal();
      } catch (_) {
        askedAt = DateTime.now();
      }
      final title = (q['contract_title'] ?? '').toString();
      final msg = (q['message'] ?? '').toString();
      built.add(AppNotification(
        id: 'contract_query_${q['queue_id']}_${askedAt.millisecondsSinceEpoch}',
        type: NotificationType.message,
        titleEn: title.isEmpty ? 'Question from FinTax – Contract' : 'Question from FinTax – Contract: $title',
        titleDe: title.isEmpty ? 'Rückfrage von FinTax – Vertrag' : 'Rückfrage von FinTax – Vertrag: $title',
        bodyEn: msg,
        bodyDe: msg,
        time: askedAt,
        isRead: false,
        target: AppNotification.targetContracts,
      ));
    }

    // Questions from FinTax about payroll → tap opens the payroll page
    for (final q in payrollQueries) {
      final askedAt = DateTime.tryParse((q['asked_at'] ?? '').toString())?.toLocal() ?? DateTime.now();
      final emp = (q['emp_name'] ?? '').toString().trim();
      final msg = (q['question'] ?? '').toString();
      built.add(AppNotification(
        id: 'payroll_query_${q['id']}_${askedAt.millisecondsSinceEpoch}',
        type: NotificationType.message,
        titleEn: emp.isEmpty ? 'Question from FinTax – Payroll' : 'Question from FinTax – Payroll: $emp',
        titleDe: emp.isEmpty ? 'Rückfrage von FinTax – Lohn' : 'Rückfrage von FinTax – Lohn: $emp',
        bodyEn: msg,
        bodyDe: msg,
        time: askedAt,
        isRead: false,
        target: AppNotification.targetPayroll,
      ));
    }

    for (final doc in docs.take(10)) {
      DateTime ts;
      try {
        ts = DateTime.parse(doc.date);
      } catch (_) {
        ts = DateTime.now();
      }
      final isReview = doc.status == 'NEEDS_ATTENTION' || doc.status == 'READY_FOR_REVIEW';
      built.add(AppNotification(
        id: 'doc_${doc.id}',
        type: isReview ? NotificationType.review : NotificationType.document,
        titleEn: isReview ? 'Document needs review' : 'Document processed',
        titleDe: isReview ? 'Beleg in Prüfung' : 'Beleg verarbeitet',
        bodyEn: '${doc.originalFilename} (${doc.status})',
        bodyDe: '${doc.originalFilename} (${doc.status})',
        time: ts,
        isRead: !isReview, titleKey: '', bodyKey: '',
      ));
    }

    for (final t in tasks) {
      built.add(AppNotification(
        id: 'task_${t.id}',
        type: NotificationType.deadline,
        titleEn: t.title,
        titleDe: t.title,
        bodyEn: t.description ?? 'Due: ${t.deadline}',
        bodyDe: t.description ?? 'Fällig: ${t.deadline}',
        time: DateTime.now(),
        isRead: t.isCompleted, titleKey: '', bodyKey: '',
      ));
    }

    for (final l in letters.take(5)) {
      built.add(AppNotification(
        id: 'corr_${l['id'] ?? built.length}',
        type: NotificationType.tax,
        titleEn: (l['letter_type'] ?? 'Tax Correspondence').toString(),
        titleDe: (l['letter_type'] ?? 'Finanzamt-Schreiben').toString(),
        bodyEn: (l['ai_summary'] ?? l['sender'] ?? '').toString(),
        bodyDe: (l['ai_summary'] ?? l['sender'] ?? '').toString(),
        time: DateTime.now(),
        isRead: false,
      ));
    }

    setState(() {
      _items
        ..clear()
        ..addAll(built.where((n) => !_dismissedIds.contains(n.id)));
      _loading = false;
    });
  }

  int get _unreadCount => _items.where((n) => !n.isRead).length;

  List<AppNotification> get _visible {
    return _items.where((n) {
      switch (_filter) {
        case 1:
          return !n.isRead;
        case 2:
          return n.type == NotificationType.document ||
              n.type == NotificationType.review ||
              n.type == NotificationType.payroll;
        case 3:
          return n.type == NotificationType.deadline || n.type == NotificationType.tax;
        case 4:
          return n.type == NotificationType.message;
        default:
          return true;
      }
    }).toList()
      ..sort((a, b) => b.time.compareTo(a.time));
  }

  bool _isToday(DateTime t) {
    final now = DateTime.now();
    return t.year == now.year && t.month == now.month && t.day == now.day;
  }

  String _timeLabel(DateTime t) {
    final diff = DateTime.now().difference(t);
    if (diff.inMinutes < 60) {
      return Tr.get('minutesAgo').replaceAll('{n}', '${diff.inMinutes.clamp(1, 59)}');
    }
    if (diff.inHours < 24) {
      return Tr.get('hoursAgo').replaceAll('{n}', '${diff.inHours}');
    }
    if (diff.inDays == 1) return Tr.get('yesterday');
    return Tr.get('daysAgo').replaceAll('{n}', '${diff.inDays}');
  }

  void _markAllRead() {
    setState(() {
      for (final n in _items) {
        n.isRead = true;
      }
    });
  }

  void _remove(AppNotification n) {
    final index = _items.indexOf(n);
    setState(() => _items.removeAt(index));
    _dismissedIds.add(n.id);
    _saveDismissed();
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(Tr.get('notifRemoved')),
          behavior: SnackBarBehavior.floating,
          action: SnackBarAction(
            label: Tr.get('undo'),
            onPressed: () {
              setState(() => _items.insert(index, n));
              _dismissedIds.remove(n.id);
              _saveDismissed();
            },
          ),
        ),
      );
  }

  /// Tap: mark as read and, for company-related notifications, open the company details page.
  Future<void> _open(AppNotification n) async {
    setState(() => n.isRead = true);
    if (n.target == AppNotification.targetCompanyDetails) {
      await Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => MasterRecordsScreen(user: widget.user)),
      );
      if (mounted) await _loadNotifications();
    } else if (n.target == AppNotification.targetContracts) {
      await Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => ContractsScreen(user: widget.user)),
      );
      if (mounted) await _loadNotifications();
    } else if (n.target == AppNotification.targetPayroll) {
      await Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => PayrollScreen(user: widget.user)),
      );
      if (mounted) await _loadNotifications();
    }
  }

  Future<void> _refresh() async {
    await _loadNotifications();
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: Tr.languageNotifier,
      builder: (context, _, _) {
        final visible = _visible;
        final today = visible.where((n) => _isToday(n.time)).toList();
        final earlier = visible.where((n) => !_isToday(n.time)).toList();

        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: RefreshIndicator(
              color: AppColors.primary,
              onRefresh: _refresh,
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.only(top: 20, bottom: 120),
                children: [
                  _buildHeader(),
                  const SizedBox(height: 18),
                  NotificationFilterBar(
                    labels: _filterKeys.map(Tr.get).toList(),
                    selectedIndex: _filter,
                    onChanged: (i) => setState(() => _filter = i),
                  ),
                  const SizedBox(height: 8),
                  if (_loading)
                    Padding(
                      padding: const EdgeInsets.all(40),
                      child: AppLoadingWidget.center(),
                    )
                  else if (visible.isEmpty)
                    EmptyState(
                      icon: Icons.notifications_off_outlined,
                      title: Tr.get('noNotifications'),
                      subtitle: Tr.get('noNotificationsSub'),
                    )
                  else ...[
                    if (today.isNotEmpty) ..._buildSection(Tr.get('today'), today),
                    if (earlier.isNotEmpty) ..._buildSection(Tr.get('earlier'), earlier),
                  ],
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _buildHeader() {
    final unread = _unreadCount;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  Tr.get('notifications'),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: AppColors.textPrimary,
                    fontSize: 26,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 4),
                Row(
                  children: [
                    if (unread > 0) ...[
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                        decoration: BoxDecoration(
                          color: AppColors.accentGoldLight,
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Text(
                          Tr.get('unreadCount').replaceAll('{count}', '$unread'),
                          style: const TextStyle(
                            color: AppColors.accentGoldDark,
                            fontSize: 11.5,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                    ],
                    Flexible(
                      child: Text(
                        Tr.get('notificationsSub'),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: AppColors.textSecondary,
                          fontSize: 13,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          if (unread > 0)
            TextButton.icon(
              onPressed: _markAllRead,
              style: TextButton.styleFrom(
                foregroundColor: AppColors.primary,
                backgroundColor: AppColors.primaryLight,
                padding: const EdgeInsets.symmetric(horizontal: 12),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              ),
              icon: const Icon(Icons.done_all_rounded, size: 18),
              label: Text(
                Tr.get('markAllRead'),
                style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700),
              ),
            ),
        ],
      ),
    );
  }

  List<Widget> _buildSection(String title, List<AppNotification> items) {
    return [
      Padding(
        padding: const EdgeInsets.fromLTRB(24, 18, 20, 10),
        child: Text(
          title.toUpperCase(),
          style: const TextStyle(
            color: AppColors.textTertiary,
            fontSize: 12,
            fontWeight: FontWeight.w800,
            letterSpacing: 0.8,
          ),
        ),
      ),
      for (final n in items)
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 10),
          child: Dismissible(
            key: ValueKey(n.id),
            direction: DismissDirection.endToStart,
            onDismissed: (_) => _remove(n),
            background: Container(
              alignment: Alignment.centerRight,
              padding: const EdgeInsets.only(right: 22),
              decoration: BoxDecoration(
                color: AppColors.redBox,
                borderRadius: BorderRadius.circular(18),
              ),
              child: const Icon(Icons.delete_outline_rounded, color: AppColors.redText),
            ),
            child: NotificationTile(
              notification: n,
              title: n.resolvedTitle,
              body: n.resolvedBody,
              timeLabel: _timeLabel(n.time),
              onTap: () => _open(n),
            ),
          ),
        ),
    ];
  }
}
