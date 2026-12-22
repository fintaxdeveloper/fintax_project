import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import '../../../../../services/api_service.dart';
import '../../../contracts/presentation/screens/contracts_screen.dart';
import '../../../master_records/presentation/screens/master_records_screen.dart';
import '../../../payroll/presentation/screens/payroll_screen.dart';
import '../../../authentication/models/user_model.dart';
import '../../../scanner/presentation/screens/camera_scan_screen.dart';
import '../../../messages/presentation/screens/messages_screen.dart';
import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
import '../widgets/home_bottom_nav.dart';
import 'home_screen.dart';
import 'documents_screen.dart';
import 'notifications_screen.dart';
import '../../../profile/presentation/screens/profile_screen.dart';

class MainShell extends StatefulWidget {
  final UserModel user;
  const MainShell({super.key, required this.user});

  @override
  State<MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<MainShell> with WidgetsBindingObserver {
  int _currentIndex = 0;
  int _messageUnread = 0;

  // ── Alert for new questions from FinTax (company details / contracts) ──
  Timer? _queryTimer;
  bool _alertOpen = false;
  final Set<String> _alertedIds = {};

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _checkNewQueries();
      _refreshMessageUnread();
    });
    // check again every minute while the app is open
    _queryTimer = Timer.periodic(const Duration(minutes: 1), (_) {
      _checkNewQueries();
      _refreshMessageUnread();
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _queryTimer?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _checkNewQueries();
      _refreshMessageUnread();
    }
  }

  Future<File> _alertedFile() async {
    final dir = await getApplicationDocumentsDirectory();
    final safeId = widget.user.id.replaceAll(RegExp(r'[^A-Za-z0-9_-]'), '_');
    return File('${dir.path}/alerted_queries_$safeId.json');
  }

  Future<void> _loadAlerted() async {
    try {
      final f = await _alertedFile();
      if (await f.exists()) {
        final decoded = jsonDecode(await f.readAsString());
        if (decoded is List) _alertedIds.addAll(decoded.map((e) => e.toString()));
      }
    } catch (_) {}
  }

  Future<void> _saveAlerted() async {
    try {
      final f = await _alertedFile();
      final list = _alertedIds.toList();
      await f.writeAsString(jsonEncode(list.length > 300 ? list.sublist(list.length - 300) : list));
    } catch (_) {}
  }

  /// Shows a pop-up once per new question from FinTax.
  Future<void> _checkNewQueries() async {
    if (_alertOpen || !mounted) return;
    if (_alertedIds.isEmpty) await _loadAlerted();
    final results = await Future.wait([
      ApiService.fetchCompanyDetailsQuery(clientId: widget.user.id),
      ApiService.fetchContractQueries(clientId: widget.user.id),
      ApiService.fetchPayrollQueries(clientId: widget.user.id),
    ]);
    if (!mounted) return;
    final company = results[0] as Map<String, dynamic>?;
    final contracts = results[1] as List<Map<String, dynamic>>;
    final payroll = results[2] as List<Map<String, dynamic>>;

    // (id, title, message, target: company | contracts | payroll)
    final fresh = <(String, String, String, String)>[];
    if (company != null) {
      final id = 'company_${company['asked_at']}';
      if (!_alertedIds.contains(id)) {
        fresh.add((id, 'Company details', (company['message'] ?? '').toString(), 'company'));
      }
    }
    for (final q in contracts) {
      final id = 'contract_${q['queue_id']}_${q['asked_at']}';
      if (!_alertedIds.contains(id)) {
        fresh.add((id, (q['contract_title'] ?? 'Contract').toString(), (q['message'] ?? '').toString(), 'contracts'));
      }
    }
    for (final q in payroll) {
      final id = 'payroll_${q['id']}_${q['asked_at']}';
      if (!_alertedIds.contains(id)) {
        final emp = (q['emp_name'] ?? '').toString().trim();
        fresh.add((id, emp.isEmpty ? 'Payroll' : 'Payroll – $emp', (q['question'] ?? '').toString(), 'payroll'));
      }
    }
    if (fresh.isEmpty) return;

    for (final f in fresh) {
      _alertedIds.add(f.$1);
    }
    await _saveAlerted();
    if (!mounted) return;

    final first = fresh.first;
    final more = fresh.length - 1;
    _alertOpen = true;
    final open = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('💬 Question from FinTax'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(first.$2, style: const TextStyle(fontWeight: FontWeight.w800)),
            const SizedBox(height: 8),
            Text(first.$3),
            if (more > 0) ...[
              const SizedBox(height: 10),
              Text('+ $more more question(s) in Notifications', style: const TextStyle(fontSize: 12.5)),
            ],
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Later')),
          ElevatedButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Answer now')),
        ],
      ),
    );
    _alertOpen = false;
    if (open == true && mounted) {
      await Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => first.$4 == 'contracts'
              ? ContractsScreen(user: widget.user)
              : first.$4 == 'payroll'
                  ? PayrollScreen(user: widget.user)
                  : MasterRecordsScreen(user: widget.user),
        ),
      );
    }
  }

  Future<void> _refreshMessageUnread() async {
    final n = await ApiService.fetchUnreadMessages(widget.user.id);
    if (mounted && n != _messageUnread) setState(() => _messageUnread = n);
  }

  void _onTabTap(int index) {
    setState(() => _currentIndex = index);
    if (index == CustomBottomNavBar.messagesIndex) {
      // the chat marks the messages as read when it opens -> badge goes away
      Future.delayed(const Duration(seconds: 2), _refreshMessageUnread);
    }
  }

  /// Notifications are no longer a tab: opened from the bell on the home screen.
  void _openNotifications() {
    Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => Scaffold(
          backgroundColor: AppColors.background,
          appBar: AppBar(
            backgroundColor: AppColors.surface,
            elevation: 0,
            iconTheme: const IconThemeData(color: AppColors.textPrimary),
            title: Text(
              Tr.get('navNotifications'),
              style: const TextStyle(color: AppColors.textPrimary, fontSize: 16, fontWeight: FontWeight.w800),
            ),
          ),
          body: NotificationsScreen(user: widget.user),
        ),
      ),
    );
  }

  void _onScanTap() async {
    // Open Camera Scanner directly or switch to Add Document tab
    final result = await Navigator.push(
      context,
      MaterialPageRoute(builder: (_) => CameraScanScreen(user: widget.user)),
    );
    if (result == true) {
      setState(() => _currentIndex = 0);
    }
  }

  @override
  Widget build(BuildContext context) {
    final List<Widget> pages = [
      HomeScreen(
        user: widget.user,
        onOpenScanner: _onScanTap,
        onViewAllDocuments: () => setState(() => _currentIndex = 1),
        onOpenNotifications: _openNotifications,
      ),
      DocumentsScreen(user: widget.user),
      MessagesScreen(
        user: widget.user,
        embedded: true,
        active: _currentIndex == CustomBottomNavBar.messagesIndex,
      ),
      ProfileScreen(user: widget.user),
    ];

    return Scaffold(
      extendBody: true, // content scrolls behind the floating nav bar
      body: IndexedStack(
        index: _currentIndex,
        children: pages,
      ),
      bottomNavigationBar: CustomBottomNavBar(
        currentIndex: _currentIndex,
        onTap: _onTabTap,
        messageUnread: _messageUnread,
      ),
    );
  }
}
