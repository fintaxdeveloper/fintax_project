import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import '../models/user_session.dart';
import '../models/document_item.dart';
import '../models/todo_task.dart';
import '../models/company_master_data.dart';
import '../core/constants/app_constants.dart';
import 'auth_service.dart';

class ApiService {
  static const String baseUrl = AppConstants.apiBaseUrl;

  static Map<String, String> _authHeaders({bool jsonContent = true}) {
    final headers = <String, String>{};
    if (jsonContent) {
      headers['Content-Type'] = 'application/json';
    }
    final token = AuthService.instance.token;
    if (token != null && token.isNotEmpty) {
      headers['Authorization'] = 'Bearer $token';
    }
    return headers;
  }

  // ---------------------------------------------------------------------------
  // CENTRALIZED HTTP WRAPPERS WITH FULL REQUEST & RESPONSE CONSOLE LOGGING
  // ---------------------------------------------------------------------------
  static void _logRequest(String method, Uri uri, {Object? body}) {
    debugPrint('================ API REQUEST ================');
    debugPrint('[$method] $uri');
    if (body != null) {
      debugPrint('Request Body: $body');
    }
  }

  static void _logResponse(String method, Uri uri, int statusCode, String body, int elapsedMs) {
    debugPrint('---------------- API RESPONSE ---------------');
    debugPrint('[$method] $uri | Status: $statusCode (${elapsedMs}ms)');
    debugPrint('Response: $body', wrapWidth: 1024);
    debugPrint('=============================================');
  }

  static void _logError(String method, Uri uri, Object error) {
    debugPrint('================ API ERROR ==================');
    debugPrint('[$method] $uri');
    debugPrint('Error: $error');
    debugPrint('=============================================');
  }

  static Future<http.Response> _get(
    Uri uri, {
    Map<String, String>? headers,
    Duration timeout = const Duration(seconds: 15),
    bool isBinary = false,
  }) async {
    final sw = Stopwatch()..start();
    _logRequest('GET', uri);
    try {
      final res = await http.get(uri, headers: headers).timeout(timeout);
      sw.stop();
      final bodyPreview = isBinary
          ? '<Binary ${res.bodyBytes.length} bytes, content-type: ${res.headers['content-type']}>'
          : res.body;
      _logResponse('GET', uri, res.statusCode, bodyPreview, sw.elapsedMilliseconds);
      return res;
    } catch (e) {
      sw.stop();
      _logError('GET', uri, e);
      rethrow;
    }
  }

  static Future<http.Response> _post(
    Uri uri, {
    Map<String, String>? headers,
    Object? body,
    Duration timeout = const Duration(seconds: 15),
  }) async {
    final sw = Stopwatch()..start();
    _logRequest('POST', uri, body: body);
    try {
      final res = await http.post(uri, headers: headers, body: body).timeout(timeout);
      sw.stop();
      _logResponse('POST', uri, res.statusCode, res.body, sw.elapsedMilliseconds);
      return res;
    } catch (e) {
      sw.stop();
      _logError('POST', uri, e);
      rethrow;
    }
  }

  static Future<http.Response> _put(
    Uri uri, {
    Map<String, String>? headers,
    Object? body,
    Duration timeout = const Duration(seconds: 15),
  }) async {
    final sw = Stopwatch()..start();
    _logRequest('PUT', uri, body: body);
    try {
      final res = await http.put(uri, headers: headers, body: body).timeout(timeout);
      sw.stop();
      _logResponse('PUT', uri, res.statusCode, res.body, sw.elapsedMilliseconds);
      return res;
    } catch (e) {
      sw.stop();
      _logError('PUT', uri, e);
      rethrow;
    }
  }

  static Future<http.Response> _delete(
    Uri uri, {
    Map<String, String>? headers,
    Duration timeout = const Duration(seconds: 15),
  }) async {
    final sw = Stopwatch()..start();
    _logRequest('DELETE', uri);
    try {
      final res = await http.delete(uri, headers: headers).timeout(timeout);
      sw.stop();
      _logResponse('DELETE', uri, res.statusCode, res.body, sw.elapsedMilliseconds);
      return res;
    } catch (e) {
      sw.stop();
      _logError('DELETE', uri, e);
      rethrow;
    }
  }

  static Future<http.Response> _sendMultipart(
    http.MultipartRequest request, {
    Duration timeout = const Duration(minutes: 5),
  }) async {
    final sw = Stopwatch()..start();
    _logRequest(
      'POST (MULTIPART)',
      request.url,
      body: 'fields=${request.fields}, files=${request.files.map((f) => '${f.filename} (${f.length}B)').toList()}',
    );
    try {
      final streamed = await request.send().timeout(timeout);
      final res = await http.Response.fromStream(streamed).timeout(timeout);
      sw.stop();
      _logResponse('POST (MULTIPART)', request.url, res.statusCode, res.body, sw.elapsedMilliseconds);
      return res;
    } catch (e) {
      sw.stop();
      _logError('POST (MULTIPART)', request.url, e);
      rethrow;
    }
  }

  // ---------------------------------------------------------------------------
  // 1. HEALTH CHECK
  // ---------------------------------------------------------------------------
  static Future<bool> checkHealth() async {
    try {
      final res = await _get(
        Uri.parse('$baseUrl/health'),
        timeout: const Duration(seconds: 8),
      );
      return res.statusCode == 200;
    } catch (_) {
      return false;
    }
  }

  // ---------------------------------------------------------------------------
  // 2. AUTHENTICATION (Login, 2FA OTP, Profile, Change Password, Privacy)
  // ---------------------------------------------------------------------------
  static Future<Map<String, dynamic>> login(String identifier, String password) async {
    try {
      final res = await _post(
        Uri.parse('$baseUrl/auth/login'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'identifier': identifier, 'password': password}),
      );

      final data = jsonDecode(res.body);
      if (res.statusCode == 200) {
        if (data['requires2FA'] == true) {
          return {
            'success': true,
            'requires2FA': true,
            'tempToken': data['tempToken'],
            'maskedEmail': data['maskedEmail'],
            'demoOtp': data['demoOtp'],
            'message': data['message'],
          };
        }
        return {
          'success': true,
          'requires2FA': false,
          'user': UserSession.fromJson(data['user'] ?? {}, data['token'] ?? ''),
          'message': data['message'],
        };
      } else {
        return {
          'success': false,
          'error': data['error'] ?? 'Anmeldung fehlgeschlagen (${res.statusCode})',
        };
      }
    } catch (e) {
      return {'success': false, 'error': 'Verbindungsfehler zum Server: $e'};
    }
  }

  static Future<Map<String, dynamic>> verifyOtp(String tempToken, String otp) async {
    try {
      final res = await _post(
        Uri.parse('$baseUrl/auth/verify-otp'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'tempToken': tempToken, 'otp': otp}),
      );

      final data = jsonDecode(res.body);
      if (res.statusCode == 200 && data['user'] != null) {
        return {
          'success': true,
          'user': UserSession.fromJson(data['user'], data['token'] ?? ''),
          'message': data['message'],
        };
      }
      return {'success': false, 'error': data['error'] ?? 'OTP-Verifizierung fehlgeschlagen'};
    } catch (e) {
      return {'success': false, 'error': 'Verbindungsfehler: $e'};
    }
  }

  static Future<Map<String, dynamic>> resendOtp(String tempToken) async {
    try {
      final res = await _post(
        Uri.parse('$baseUrl/auth/resend-otp'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'tempToken': tempToken}),
      );

      final data = jsonDecode(res.body);
      if (res.statusCode == 200) {
        return {
          'success': true,
          'demoOtp': data['demoOtp'],
          'message': data['message'],
        };
      }
      return {'success': false, 'error': data['error'] ?? 'Code konnte nicht erneut gesendet werden'};
    } catch (e) {
      return {'success': false, 'error': 'Verbindungsfehler: $e'};
    }
  }

  static Future<Map<String, dynamic>?> fetchProfile(String userId) async {
    try {
      final res = await _get(
        Uri.parse('$baseUrl/auth/profile?userId=${Uri.encodeComponent(userId)}'),
        headers: _authHeaders(),
        timeout: const Duration(seconds: 10),
      );
      if (res.statusCode == 200) {
        return Map<String, dynamic>.from(jsonDecode(res.body));
      }
    } catch (_) {}
    return null;
  }

  static Future<Map<String, dynamic>> updateProfile({
    String? name,
    String? phone,
    String? city,
  }) async {
    try {
      final res = await _put(
        Uri.parse('$baseUrl/auth/profile'),
        headers: _authHeaders(),
        body: jsonEncode({
          if (name != null) 'name': name,
          if (phone != null) 'phone': phone,
          if (city != null) 'city': city,
        }),
      );
      final data = jsonDecode(res.body);
      if (res.statusCode == 200 && data['success'] == true) {
        final currentToken = AuthService.instance.token ?? '';
        final updatedUser = data['user'] is Map<String, dynamic>
            ? UserSession.fromJson(data['user'], currentToken)
            : null;
        if (updatedUser != null) {
          AuthService.instance.setUser(updatedUser);
        }
        return {'success': true, 'user': updatedUser, 'message': data['message']};
      }
      return {'success': false, 'error': data['error'] ?? 'Profil konnte nicht aktualisiert werden'};
    } catch (e) {
      return {'success': false, 'error': 'Verbindungsfehler: $e'};
    }
  }

  static Future<Map<String, dynamic>> uploadProfileAvatar({
    required String filename,
    required List<int> bytes,
  }) async {
    try {
      final request = http.MultipartRequest('POST', Uri.parse('$baseUrl/auth/profile/avatar'));
      request.headers.addAll(_authHeaders(jsonContent: false));
      request.files.add(http.MultipartFile.fromBytes('avatar', bytes, filename: filename));
      final response = await _sendMultipart(request, timeout: const Duration(seconds: 45));
      final data = jsonDecode(response.body);
      final ok = (response.statusCode == 200 || response.statusCode == 201) && data['success'] == true;
      if (ok) {
        final currentToken = AuthService.instance.token ?? '';
        final updatedUser = data['user'] is Map<String, dynamic>
            ? UserSession.fromJson(data['user'], currentToken)
            : AuthService.instance.currentUser?.copyWith(profileImage: data['profile_image']?.toString());
        if (updatedUser != null) {
          AuthService.instance.setUser(updatedUser);
        }
        return {'success': true, 'user': updatedUser, 'profile_image': data['profile_image']};
      }
      return {'success': false, 'error': data['error'] ?? 'Profilbild-Upload fehlgeschlagen'};
    } catch (e) {
      return {'success': false, 'error': 'Upload-Fehler: $e'};
    }
  }

  static Future<Map<String, dynamic>> changePassword({
    required String userId,
    required String currentPassword,
    required String newPassword,
  }) async {
    try {
      final res = await _post(
        Uri.parse('$baseUrl/auth/change-password'),
        headers: _authHeaders(),
        body: jsonEncode({
          'userId': userId,
          'currentPassword': currentPassword,
          'newPassword': newPassword,
        }),
      );
      final data = jsonDecode(res.body);
      if (res.statusCode == 200 && data['success'] == true) {
        return {'success': true, 'message': data['message']};
      }
      return {'success': false, 'error': data['error'] ?? 'Passwortänderung fehlgeschlagen'};
    } catch (e) {
      return {'success': false, 'error': 'Verbindungsfehler: $e'};
    }
  }

  static Future<Map<String, dynamic>> acceptPrivacy(String userId) async {
    try {
      final res = await _post(
        Uri.parse('$baseUrl/auth/accept-privacy'),
        headers: _authHeaders(),
        body: jsonEncode({'userId': userId}),
      );
      final data = jsonDecode(res.body);
      if (res.statusCode == 200 && data['success'] == true) {
        return {'success': true, 'message': data['message']};
      }
      return {'success': false, 'error': data['error'] ?? 'Datenschutzbestätigung fehlgeschlagen'};
    } catch (e) {
      return {'success': false, 'error': 'Verbindungsfehler: $e'};
    }
  }

  // ---------------------------------------------------------------------------
  // 3. DOCUMENTS (List, Upload, Delete, File URL, Authenticated Download)
  // ---------------------------------------------------------------------------
  static Future<List<DocumentItem>> fetchClientDocuments({String? clientId}) async {
    try {
      final effectiveClientId = clientId ?? AuthService.instance.currentUser?.id;
      final uri = (effectiveClientId != null && effectiveClientId.isNotEmpty)
          ? Uri.parse('$baseUrl/documents?client_id=${Uri.encodeComponent(effectiveClientId)}')
          : Uri.parse('$baseUrl/documents');

      final res = await _get(uri, headers: _authHeaders());

      if (res.statusCode == 200) {
        final decoded = jsonDecode(res.body);
        if (decoded is List) {
          return decoded
              .whereType<Map<String, dynamic>>()
              .map((item) => DocumentItem.fromJson(item))
              .toList();
        }
      }
      return [];
    } catch (_) {
      return [];
    }
  }

  static Future<Map<String, dynamic>> uploadDocument({
    required String filename,
    required String category,
    required String clientId,
    required List<int> bytes,
    String? notes,
    List<String>? subTypes,
    int? year,
    int? month,
  }) async {
    try {
      final backendCategory = _mapCategoryForBackend(category);
      final request = http.MultipartRequest('POST', Uri.parse('$baseUrl/documents/upload'));
      request.headers.addAll(_authHeaders(jsonContent: false));
      request.fields['client_id'] = clientId;
      request.fields['category'] = backendCategory;
      if (notes != null && notes.trim().isNotEmpty) {
        request.fields['notes'] = notes.trim();
      }
      if (subTypes != null && subTypes.isNotEmpty) {
        request.fields['sub_types'] = jsonEncode(subTypes);
      }
      if (year != null) {
        request.fields['year'] = year.toString();
      }
      if (month != null) {
        request.fields['month'] = month.toString().padLeft(2, '0');
      }
      request.files.add(http.MultipartFile.fromBytes('document', bytes, filename: filename));

      final response = await _sendMultipart(request);
      final data = jsonDecode(response.body);
      final ok = response.statusCode == 201 || response.statusCode == 200;
      DocumentItem? doc;
      if (ok && data is Map && data['document'] is Map<String, dynamic>) {
        doc = DocumentItem.fromJson(data['document']);
      }
      return {
        'success': ok,
        'data': data,
        'document': doc,
        'error': ok ? null : (data is Map ? data['error'] : 'Upload fehlgeschlagen (${response.statusCode})'),
      };
    } catch (e) {
      return {'success': false, 'error': 'Upload-Fehler: $e'};
    }
  }

  /// Backward-compatible alias for screens calling `uploadSimulatedDocument`.
  static Future<Map<String, dynamic>> uploadSimulatedDocument({
    required String filename,
    required String category,
    required String clientId,
    required List<int> bytes,
    String? notes,
    List<String>? subTypes,
    int? year,
    int? month,
  }) {
    return uploadDocument(
      filename: filename,
      category: category,
      clientId: clientId,
      bytes: bytes,
      notes: notes,
      subTypes: subTypes,
      year: year,
      month: month,
    );
  }

  static Future<bool> deleteDocument(String documentId) async {
    try {
      final res = await _delete(
        Uri.parse('$baseUrl/documents/${Uri.encodeComponent(documentId)}?force=true'),
        headers: _authHeaders(),
      );
      return res.statusCode == 200 || res.statusCode == 204;
    } catch (_) {
      return false;
    }
  }

  static String getDocumentViewUrl(String documentId) {
    return '$baseUrl/documents/${Uri.encodeComponent(documentId)}/view';
  }

  static Future<({Uint8List? bytes, String? contentType, String? error})> downloadDocumentBytes(
    String documentId,
  ) async {
    try {
      final res = await _get(
        Uri.parse(getDocumentViewUrl(documentId)),
        headers: _authHeaders(jsonContent: false),
        timeout: const Duration(seconds: 45),
        isBinary: true,
      );
      if (res.statusCode == 200) {
        return (
          bytes: res.bodyBytes,
          contentType: res.headers['content-type'],
          error: null,
        );
      }
      return (
        bytes: null,
        contentType: null,
        error: 'Dokument konnte nicht geladen werden (${res.statusCode})',
      );
    } catch (e) {
      return (
        bytes: null,
        contentType: null,
        error: 'Verbindungsfehler: $e',
      );
    }
  }

  static String _mapCategoryForBackend(String category) {
    switch (category) {
      case '00_Gruendung':
        return '00_Stammdaten';
      case '00_Schriftverkehr':
        return '03_Schriftverkehr';
      default:
        return category;
    }
  }

  // ---------------------------------------------------------------------------
  // 4. TASKS & CORRESPONDENCE
  // ---------------------------------------------------------------------------
  static Future<List<TodoTask>> fetchTasks({String? clientId}) async {
    try {
      final effectiveClientId = clientId ?? AuthService.instance.currentUser?.id;
      final uri = (effectiveClientId != null && effectiveClientId.isNotEmpty)
          ? Uri.parse('$baseUrl/tasks?client_id=${Uri.encodeComponent(effectiveClientId)}')
          : Uri.parse('$baseUrl/tasks');

      final res = await _get(
        uri,
        headers: _authHeaders(),
        timeout: const Duration(seconds: 12),
      );

      if (res.statusCode == 200) {
        final decoded = jsonDecode(res.body);
        if (decoded is List) {
          return decoded.whereType<Map<String, dynamic>>().map((t) {
            final status = (t['status'] ?? 'OPEN').toString().toUpperCase();
            final due = (t['due_date'] ?? '').toString();
            return TodoTask(
              id: (t['id'] ?? '').toString(),
              title: (t['title'] ?? 'Aufgabe').toString(),
              description: t['description']?.toString(),
              category: '01_FiBu',
              deadline: due.isNotEmpty ? _formatDate(due) : 'Offen',
              isCompleted: status == 'DONE' || status == 'COMPLETED' || status == 'CLOSED',
              priority: status == 'URGENT' ? TaskPriority.high : TaskPriority.normal,
              assignedBy: (t['created_by'] ?? 'FinTax Kanzlei').toString(),
            );
          }).toList();
        }
      }
      return [];
    } catch (_) {
      return [];
    }
  }

  static Future<List<Map<String, dynamic>>> fetchCorrespondence({String? clientId}) async {
    try {
      final effectiveClientId = clientId ?? AuthService.instance.currentUser?.id;
      final uri = (effectiveClientId != null && effectiveClientId.isNotEmpty)
          ? Uri.parse('$baseUrl/correspondence?client_id=${Uri.encodeComponent(effectiveClientId)}')
          : Uri.parse('$baseUrl/correspondence');
      final res = await _get(
        uri,
        headers: _authHeaders(),
        timeout: const Duration(seconds: 12),
      );
      if (res.statusCode == 200) {
        final decoded = jsonDecode(res.body);
        if (decoded is List) {
          return decoded.whereType<Map<String, dynamic>>().toList();
        }
      }
    } catch (_) {}
    return [];
  }

  static Future<Map<String, dynamic>> uploadCorrespondence({
    required String filename,
    required List<int> bytes,
    String? clientId,
    String? whatToDo,
    String? receivedDate,
  }) async {
    try {
      final effectiveClientId = clientId ?? AuthService.instance.currentUser?.id;
      final request = http.MultipartRequest('POST', Uri.parse('$baseUrl/correspondence/upload'));
      request.headers.addAll(_authHeaders(jsonContent: false));
      if (effectiveClientId != null && effectiveClientId.isNotEmpty) {
        request.fields['client_id'] = effectiveClientId;
      }
      if (whatToDo != null && whatToDo.isNotEmpty) {
        request.fields['what_to_do'] = whatToDo;
      }
      if (receivedDate != null && receivedDate.isNotEmpty) {
        request.fields['received_date'] = receivedDate;
      }
      request.files.add(http.MultipartFile.fromBytes('letter', bytes, filename: filename));
      final response = await _sendMultipart(request, timeout: const Duration(seconds: 60));
      final data = jsonDecode(response.body);
      final ok = response.statusCode == 200 || response.statusCode == 201;
      return {'success': ok, 'data': data, 'correspondence': data is Map ? data['correspondence'] : null, 'error': ok ? null : data['error']};
    } catch (e) {
      return {'success': false, 'error': 'Upload-Fehler: $e'};
    }
  }

  static Future<Map<String, dynamic>> markCorrespondencePaid(
    String letterId, {
    bool isPaid = true,
  }) async {
    try {
      final res = await _put(
        Uri.parse('$baseUrl/correspondence/${Uri.encodeComponent(letterId)}/mark-paid'),
        headers: _authHeaders(),
        body: jsonEncode({'is_paid': isPaid}),
      );
      final data = jsonDecode(res.body);
      final ok = res.statusCode == 200;
      return {
        'success': ok,
        'correspondence': data is Map ? data['correspondence'] : null,
        'error': ok ? null : (data is Map ? data['error'] : 'Error (${res.statusCode})'),
      };
    } catch (e) {
      return {'success': false, 'error': '$e'};
    }
  }

  // ---------------------------------------------------------------------------
  // 5. PAYROLL (Employees CRUD, Events, Submissions, Payslips, Timesheets)
  // ---------------------------------------------------------------------------
  static Future<Map<String, dynamic>> fetchPayrollOverview({
    String? clientId,
  }) async {
    final effectiveClientId = clientId ?? AuthService.instance.currentUser?.id;
    try {
      final uri = (effectiveClientId != null && effectiveClientId.isNotEmpty)
          ? Uri.parse(
              '$baseUrl/payroll/overview?client_id=${Uri.encodeComponent(effectiveClientId)}',
            )
          : Uri.parse('$baseUrl/payroll/overview');
      final res = await _get(
        uri,
        headers: _authHeaders(),
        timeout: const Duration(seconds: 15),
      );
      if (res.statusCode == 200) {
        final decoded = jsonDecode(res.body);
        if (decoded is Map) {
          final rawEmployees = decoded['employees'] is List
              ? (decoded['employees'] as List)
                  .whereType<Map>()
                  .map((e) => PayrollEmployee.fromJson(Map<String, dynamic>.from(e)))
                  .toList()
              : <PayrollEmployee>[];
          final actions = decoded['actionNeeded'] is List
              ? (decoded['actionNeeded'] as List)
                  .whereType<Map>()
                  .map((e) => Map<String, dynamic>.from(e))
                  .toList()
              : <Map<String, dynamic>>[];
          return {
            'success': true,
            'employees': rawEmployees,
            'sofortmeldungRequired': decoded['sofortmeldungRequired'] != false,
            'companyNumber': (decoded['companyNumber'] ?? '').toString(),
            'industry': (decoded['industry'] ?? '').toString(),
            'actionNeeded': actions,
          };
        }
      }
    } catch (_) {}
    final fallbackEmps = await fetchPayrollEmployees(clientId: effectiveClientId);
    return {
      'success': false,
      'employees': fallbackEmps,
      'sofortmeldungRequired': true,
      'companyNumber': '',
      'industry': '',
      'actionNeeded': <Map<String, dynamic>>[],
    };
  }

  static Future<Map<String, dynamic>> savePayrollEmployeeDraft(
    Map<String, dynamic> payload,
  ) async {
    try {
      final existingId = (payload['id'] ?? '').toString().trim();
      final uri = existingId.isNotEmpty
          ? Uri.parse('$baseUrl/payroll/employees/${Uri.encodeComponent(existingId)}/draft')
          : Uri.parse('$baseUrl/payroll/employees/draft');
      final res = existingId.isNotEmpty
          ? await _put(uri, headers: _authHeaders(), body: jsonEncode(payload))
          : await _post(uri, headers: _authHeaders(), body: jsonEncode(payload));
      final decoded = jsonDecode(res.body);
      final ok = (res.statusCode == 200 || res.statusCode == 201) &&
          decoded is Map &&
          decoded['success'] == true;
      return {
        'success': ok,
        'employee': ok && decoded['employee'] is Map
            ? PayrollEmployee.fromJson(Map<String, dynamic>.from(decoded['employee']))
            : null,
        'error': ok ? null : (decoded is Map ? decoded['error']?.toString() : 'Draft save failed'),
      };
    } catch (e) {
      return {'success': false, 'error': 'Connection error: $e'};
    }
  }

  static Future<Map<String, dynamic>> submitImmediateNotification(
    Map<String, dynamic> payload,
  ) async {
    try {
      final res = await _post(
        Uri.parse('$baseUrl/payroll/employees/sofortmeldung'),
        headers: _authHeaders(),
        body: jsonEncode(payload),
      );
      final decoded = jsonDecode(res.body);
      final ok = (res.statusCode == 200 || res.statusCode == 201) &&
          decoded is Map &&
          decoded['success'] == true;
      return {
        'success': ok,
        'employee': ok && decoded['employee'] is Map
            ? PayrollEmployee.fromJson(Map<String, dynamic>.from(decoded['employee']))
            : null,
        'deadlineMet': decoded is Map ? decoded['deadlineMet'] != false : true,
        'earliestStartLabel': decoded is Map ? (decoded['earliestStartLabel'] ?? '').toString() : '',
        'error': ok ? null : (decoded is Map ? decoded['error']?.toString() : 'Submit failed'),
      };
    } catch (e) {
      return {'success': false, 'error': 'Connection error: $e'};
    }
  }

  static Future<Map<String, dynamic>> scanEmployeeDocuments({
    required String clientId,
    required List<({String docType, String filename, List<int> bytes})> files,
  }) async {
    try {
      final request = http.MultipartRequest(
        'POST',
        Uri.parse('$baseUrl/payroll/employees/scan-docs'),
      );
      request.headers.addAll(_authHeaders(jsonContent: false));
      request.fields['client_id'] = clientId;
      request.fields['doc_types'] = jsonEncode(files.map((f) => f.docType).toList());
      for (final f in files) {
        request.files.add(
          http.MultipartFile.fromBytes('files', f.bytes, filename: f.filename),
        );
      }
      final response = await _sendMultipart(
        request,
        timeout: const Duration(seconds: 90),
      );
      final decoded = jsonDecode(response.body);
      final ok = response.statusCode == 200 && decoded is Map && decoded['success'] == true;
      return {
        'success': ok,
        'fields': ok && decoded['fields'] is Map
            ? Map<String, String>.from(
                (decoded['fields'] as Map).map((k, v) => MapEntry(k.toString(), v?.toString() ?? '')),
              )
            : <String, String>{},
        'sources': ok && decoded['sources'] is Map
            ? Map<String, String>.from(
                (decoded['sources'] as Map).map((k, v) => MapEntry(k.toString(), v?.toString() ?? '')),
              )
            : <String, String>{},
        'error': ok ? null : (decoded is Map ? decoded['error']?.toString() : 'Scan failed'),
      };
    } catch (e) {
      return {'success': false, 'error': 'Scan error: $e'};
    }
  }

  static Future<Map<String, dynamic>> submitPayrollTimesheet({
    required String clientId,
    required String period,
    required String mode, // 'file' or 'hours'
    Map<String, String>? hoursMap,
    List<int>? fileBytes,
    String? filename,
  }) async {
    try {
      final request = http.MultipartRequest(
        'POST',
        Uri.parse('$baseUrl/payroll/timesheets'),
      );
      request.headers.addAll(_authHeaders(jsonContent: false));
      request.fields['client_id'] = clientId;
      request.fields['period'] = period;
      request.fields['mode'] = mode;
      if (hoursMap != null && hoursMap.isNotEmpty) {
        request.fields['hours_json'] = jsonEncode(hoursMap);
      }
      if (fileBytes != null && fileBytes.isNotEmpty && filename != null) {
        request.files.add(
          http.MultipartFile.fromBytes('file', fileBytes, filename: filename),
        );
      }
      final response = await _sendMultipart(request, timeout: const Duration(seconds: 60));
      final decoded = jsonDecode(response.body);
      final ok = (response.statusCode == 200 || response.statusCode == 201) &&
          decoded is Map &&
          decoded['success'] == true;
      return {
        'success': ok,
        'timesheet': ok ? decoded['timesheet'] : null,
        'error': ok ? null : (decoded is Map ? decoded['error']?.toString() : 'Submit failed'),
      };
    } catch (e) {
      return {'success': false, 'error': 'Connection error: $e'};
    }
  }

  static Future<List<Map<String, dynamic>>> fetchPayrollTimesheets({
    String? clientId,
  }) async {
    final effectiveClientId = clientId ?? AuthService.instance.currentUser?.id;
    try {
      final uri = (effectiveClientId != null && effectiveClientId.isNotEmpty)
          ? Uri.parse('$baseUrl/payroll/timesheets?client_id=${Uri.encodeComponent(effectiveClientId)}')
          : Uri.parse('$baseUrl/payroll/timesheets');
      final res = await _get(uri, headers: _authHeaders(), timeout: const Duration(seconds: 12));
      if (res.statusCode == 200) {
        final decoded = jsonDecode(res.body);
        if (decoded is Map && decoded['timesheets'] is List) {
          return (decoded['timesheets'] as List)
              .whereType<Map>()
              .map((e) => Map<String, dynamic>.from(e))
              .toList();
        }
      }
    } catch (_) {}
    return [];
  }

  static Future<Map<String, dynamic>> createPayrollEmployee(
    Map<String, dynamic> payload,
  ) async {
    try {
      final res = await _post(
        Uri.parse('$baseUrl/payroll/employees'),
        headers: _authHeaders(),
        body: jsonEncode(payload),
      );
      if (res.statusCode == 201 || res.statusCode == 200) {
        final decoded = jsonDecode(res.body);
        final empJson = decoded is Map && decoded['employee'] is Map<String, dynamic>
            ? Map<String, dynamic>.from(decoded['employee'])
            : (decoded is Map<String, dynamic> ? decoded : null);
        return {
          'success': true,
          'employee': empJson != null ? PayrollEmployee.fromJson(empJson) : null,
          'data': decoded,
        };
      }
      // Graceful fallback if remote server has not yet deployed /payroll/employees
      if (res.statusCode == 404) {
        final now = DateTime.now();
        final period = '${now.year}-${now.month.toString().padLeft(2, '0')}';
        final fullName =
            '${(payload['first_name'] ?? '').toString().trim()} ${(payload['last_name'] ?? '').toString().trim()}'
                .trim();
        final fallbackRes = await submitPayroll(
          clientId: (payload['client_id'] ?? '').toString(),
          employeeName: fullName,
          submissionType: 'NEW_HIRE',
          period: period,
          data: payload,
        );
        if (fallbackRes['success'] == true) {
          final sub = fallbackRes['data']?['submission'];
          final empMap = Map<String, dynamic>.from(payload);
          empMap['id'] = sub?['id']?.toString() ?? 'emp_${now.millisecondsSinceEpoch}';
          empMap['status'] = 'ACTIVE';
          return {
            'success': true,
            'employee': PayrollEmployee.fromJson(empMap),
            'data': fallbackRes['data'],
          };
        }
        return fallbackRes;
      }
      final decoded = jsonDecode(res.body);
      return {
        'success': false,
        'error': decoded is Map ? (decoded['error'] ?? 'Could not save employee') : 'Could not save employee',
      };
    } catch (e) {
      return {'success': false, 'error': 'Connection error: $e'};
    }
  }

  static Future<List<PayrollEmployee>> fetchPayrollEmployees({
    String? clientId,
    String? status,
  }) async {
    try {
      final effectiveClientId = clientId ?? AuthService.instance.currentUser?.id;
      final queryParams = <String, String>{};
      if (effectiveClientId != null && effectiveClientId.isNotEmpty) {
        queryParams['client_id'] = effectiveClientId;
      }
      if (status != null && status.isNotEmpty) {
        queryParams['status'] = status;
      }
      final uri = Uri.parse('$baseUrl/payroll/employees')
          .replace(queryParameters: queryParams.isEmpty ? null : queryParams);

      final res = await _get(
        uri,
        headers: _authHeaders(),
        timeout: const Duration(seconds: 12),
      );

      if (res.statusCode == 200) {
        final decoded = jsonDecode(res.body);
        if (decoded is List) {
          return decoded
              .whereType<Map<String, dynamic>>()
              .map(PayrollEmployee.fromJson)
              .toList();
        }
      }

      // Fallback to /payroll/submissions if /payroll/employees is not yet deployed
      if (res.statusCode == 404) {
        final fallbackUri = (effectiveClientId != null && effectiveClientId.isNotEmpty)
            ? Uri.parse('$baseUrl/payroll/submissions?client_id=${Uri.encodeComponent(effectiveClientId)}')
            : Uri.parse('$baseUrl/payroll/submissions');
        final subRes = await _get(
          fallbackUri,
          headers: _authHeaders(),
          timeout: const Duration(seconds: 12),
        );
        if (subRes.statusCode == 200) {
          final decoded = jsonDecode(subRes.body);
          if (decoded is List) {
            final seen = <String>{};
            final employees = <PayrollEmployee>[];
            for (final item in decoded.whereType<Map<String, dynamic>>()) {
              final name = (item['employee_name'] ?? '').toString().trim();
              if (name.isEmpty || seen.contains(name.toLowerCase())) continue;
              seen.add(name.toLowerCase());
              final rawData = item['data_json'] is Map
                  ? Map<String, dynamic>.from(item['data_json'])
                  : <String, dynamic>{};
              rawData['id'] = (item['id'] ?? 'emp_${employees.length + 1}').toString();
              rawData['client_id'] = (item['client_id'] ?? '').toString();
              rawData['employee_name'] = name;
              rawData['job_title'] ??= rawData['position'] ?? 'Employee';
              rawData['employee_code'] ??= rawData['employee_id'] ?? 'MA-${(employees.length + 1).toString().padLeft(3, '0')}';
              rawData['start_date'] ??= item['period'] ?? '';
              rawData['status'] ??= (item['status'] ?? 'ACTIVE');
              employees.add(PayrollEmployee.fromJson(rawData));
            }
            return employees;
          }
        }
      }
      return [];
    } catch (_) {
      return [];
    }
  }

  static Future<PayrollEmployee?> fetchPayrollEmployeeById(String id) async {
    try {
      final res = await _get(
        Uri.parse('$baseUrl/payroll/employees/${Uri.encodeComponent(id)}'),
        headers: _authHeaders(),
        timeout: const Duration(seconds: 12),
      );
      if (res.statusCode == 200) {
        final decoded = jsonDecode(res.body);
        if (decoded is Map && decoded['employee'] is Map<String, dynamic>) {
          return PayrollEmployee.fromJson(Map<String, dynamic>.from(decoded['employee']));
        }
      }
    } catch (_) {}
    return null;
  }

  static Future<Map<String, dynamic>> updatePayrollEmployee(
    String id,
    Map<String, dynamic> updates,
  ) async {
    try {
      final res = await _put(
        Uri.parse('$baseUrl/payroll/employees/${Uri.encodeComponent(id)}'),
        headers: _authHeaders(),
        body: jsonEncode(updates),
      );
      final decoded = jsonDecode(res.body);
      final ok = res.statusCode == 200;
      return {
        'success': ok,
        'employee': ok && decoded is Map && decoded['employee'] is Map<String, dynamic>
            ? PayrollEmployee.fromJson(Map<String, dynamic>.from(decoded['employee']))
            : null,
        'error': ok ? null : (decoded is Map ? decoded['error'] : 'Update failed'),
      };
    } catch (e) {
      return {'success': false, 'error': 'Connection error: $e'};
    }
  }

  static Future<Map<String, dynamic>> addPayrollEmployeeEvent(
    String id, {
    required String type, // SICK_NOTE, PAY_CHANGE, LEAVING
    String? date,
    String? details,
    String? wageAmount,
    String? hoursPerWeek,
    String? payType,
    String? leavingDate,
  }) async {
    try {
      final res = await _post(
        Uri.parse('$baseUrl/payroll/employees/${Uri.encodeComponent(id)}/events'),
        headers: _authHeaders(),
        body: jsonEncode({
          'type': type,
          if (date != null) 'date': date,
          if (details != null) 'details': details,
          if (wageAmount != null) 'wage_amount': wageAmount,
          if (hoursPerWeek != null) 'hours_per_week': hoursPerWeek,
          if (payType != null) 'pay_type': payType,
          if (leavingDate != null) 'leaving_date': leavingDate,
        }),
      );
      final decoded = jsonDecode(res.body);
      final ok = res.statusCode == 200 || res.statusCode == 201;
      return {
        'success': ok,
        'employee': ok && decoded is Map && decoded['employee'] is Map<String, dynamic>
            ? PayrollEmployee.fromJson(Map<String, dynamic>.from(decoded['employee']))
            : null,
        'error': ok ? null : (decoded is Map ? decoded['error'] : 'Event failed'),
      };
    } catch (e) {
      return {'success': false, 'error': 'Connection error: $e'};
    }
  }

  static Future<List<Map<String, dynamic>>> fetchPayslips({String? clientId}) async {
    try {
      final effectiveClientId = clientId ?? AuthService.instance.currentUser?.id;
      final uri = (effectiveClientId != null && effectiveClientId.isNotEmpty)
          ? Uri.parse('$baseUrl/payroll/payslips?client_id=${Uri.encodeComponent(effectiveClientId)}')
          : Uri.parse('$baseUrl/payroll/payslips');
      final res = await _get(
        uri,
        headers: _authHeaders(),
        timeout: const Duration(seconds: 12),
      );
      if (res.statusCode == 200) {
        final decoded = jsonDecode(res.body);
        if (decoded is List) {
          return decoded.whereType<Map<String, dynamic>>().toList();
        }
      }
    } catch (_) {}
    return [];
  }

  static Future<Map<String, dynamic>> submitPayroll({
    required String clientId,
    required String employeeName,
    required String submissionType, // NEW_HIRE, HOURS_OVERTIME, SICK_NOTE, BONUS
    required String period,
    Map<String, dynamic>? data,
  }) async {
    try {
      final res = await _post(
        Uri.parse('$baseUrl/payroll/submit'),
        headers: _authHeaders(),
        body: jsonEncode({
          'client_id': clientId,
          'employee_name': employeeName,
          'submission_type': submissionType,
          'period': period,
          'data': data ?? {},
        }),
      );
      final decoded = jsonDecode(res.body);
      final ok = res.statusCode == 201 || res.statusCode == 200;
      return {
        'success': ok,
        'data': decoded,
        'error': ok ? null : (decoded['error'] ?? 'Übermittlung fehlgeschlagen'),
      };
    } catch (e) {
      return {'success': false, 'error': 'Verbindungsfehler: $e'};
    }
  }

  // ---------------------------------------------------------------------------
  // 5B. BANK ACCOUNTS & CARD IBAN SCANNER
  // ---------------------------------------------------------------------------
  static Future<List<Map<String, dynamic>>> fetchBankAccounts({
    String? clientId,
  }) async {
    final effectiveClientId = clientId ?? AuthService.instance.currentUser?.id;
    try {
      final uri = (effectiveClientId != null && effectiveClientId.isNotEmpty)
          ? Uri.parse(
              '$baseUrl/bank-accounts?client_id=${Uri.encodeComponent(effectiveClientId)}',
            )
          : Uri.parse('$baseUrl/bank-accounts');
      final res = await _get(
        uri,
        headers: _authHeaders(),
        timeout: const Duration(seconds: 12),
      );
      if (res.statusCode == 200) {
        final decoded = jsonDecode(res.body);
        final list = decoded is List
            ? decoded
            : (decoded is Map && decoded['accounts'] is List
                  ? decoded['accounts'] as List
                  : <dynamic>[]);
        return list
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
      }
    } catch (_) {}
    return [];
  }

  static Future<Map<String, dynamic>> createBankAccount({
    required String clientId,
    required String iban,
    String? label,
    String? bankName,
    String? bic,
  }) async {
    try {
      final res = await _post(
        Uri.parse('$baseUrl/bank-accounts'),
        headers: _authHeaders(),
        body: jsonEncode({
          'client_id': clientId,
          'iban': iban,
          if (label != null && label.trim().isNotEmpty) 'label': label.trim(),
          if (bankName != null && bankName.trim().isNotEmpty)
            'bank_name': bankName.trim(),
          if (bic != null && bic.trim().isNotEmpty) 'bic': bic.trim(),
        }),
      );
      final ok = res.statusCode == 201 || res.statusCode == 200;
      dynamic decoded;
      try {
        decoded = jsonDecode(res.body);
      } catch (_) {
        decoded = null;
      }
      if (!ok) {
        final serverErr = decoded is Map && decoded['error'] != null
            ? decoded['error'].toString()
            : 'Server returned HTTP ${res.statusCode}';
        return {'success': false, 'httpStatus': res.statusCode, 'error': serverErr};
      }
      return {
        'success': true,
        'account': decoded is Map && decoded['account'] is Map
            ? Map<String, dynamic>.from(decoded['account'])
            : null,
        'error': null,
      };
    } catch (e) {
      return {'success': false, 'error': 'Connection error: $e'};
    }
  }

  static Future<Map<String, dynamic>> scanBankCardImage({
    required List<int> bytes,
    required String filename,
  }) async {
    try {
      final request = http.MultipartRequest(
        'POST',
        Uri.parse('$baseUrl/bank-accounts/scan-card'),
      );
      request.headers.addAll(_authHeaders(jsonContent: false));
      request.files.add(
        http.MultipartFile.fromBytes('card', bytes, filename: filename),
      );
      final response = await _sendMultipart(
        request,
        timeout: const Duration(seconds: 60),
      );
      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = null;
      }
      if (response.statusCode == 404) {
        return {
          'success': false,
          'httpStatus': 404,
          'error':
              'Card scan API is not deployed on server yet (HTTP 404).',
        };
      }
      if (response.statusCode >= 500 || response.statusCode < 200 || response.statusCode >= 300) {
        final msg = decoded is Map && decoded['error'] != null
            ? decoded['error'].toString()
            : 'Server error (HTTP ${response.statusCode})';
        return {'success': false, 'httpStatus': response.statusCode, 'error': msg};
      }
      if (decoded is Map) {
        return {
          ...Map<String, dynamic>.from(decoded),
          'httpStatus': response.statusCode,
        };
      }
      return {'success': false, 'error': 'Invalid response from server'};
    } catch (e) {
      return {'success': false, 'error': 'Scan error: $e'};
    }
  }

  static Future<bool> deleteBankAccount(
    String accountId, {
    String? clientId,
  }) async {
    try {
      final uri = (clientId != null && clientId.isNotEmpty)
          ? Uri.parse(
              '$baseUrl/bank-accounts/${Uri.encodeComponent(accountId)}?client_id=${Uri.encodeComponent(clientId)}',
            )
          : Uri.parse(
              '$baseUrl/bank-accounts/${Uri.encodeComponent(accountId)}',
            );
      final res = await _delete(uri, headers: _authHeaders());
      return res.statusCode == 200;
    } catch (_) {
      return false;
    }
  }

  // ---------------------------------------------------------------------------
  // 5C. CASH REGISTER (KASSE) ENTRIES
  // ---------------------------------------------------------------------------
  static Future<List<Map<String, dynamic>>> fetchCashEntries({
    required String clientId,
    int? month,
    int? year,
  }) async {
    try {
      final params = <String, String>{'client_id': clientId};
      if (month != null) params['month'] = month.toString();
      if (year != null) params['year'] = year.toString();
      final uri = Uri.parse('$baseUrl/cash-entries').replace(queryParameters: params);
      final res = await _get(
        uri,
        headers: _authHeaders(),
        timeout: const Duration(seconds: 12),
      );
      if (res.statusCode == 200) {
        final decoded = jsonDecode(res.body);
        final list = decoded is List
            ? decoded
            : (decoded is Map && decoded['entries'] is List
                  ? decoded['entries'] as List
                  : <dynamic>[]);
        return list
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
      }
    } catch (_) {}
    return [];
  }

  static Future<Map<String, dynamic>> createCashEntry({
    required String clientId,
    required String title,
    required double amount,
    required bool isIncome,
    String? category,
    String? description,
    bool isGross = true,
    String? vatRate,
    required DateTime entryDate,
    int? month,
    int? year,
    String? receiptDocumentId,
    String? receiptFilename,
  }) async {
    try {
      final res = await _post(
        Uri.parse('$baseUrl/cash-entries'),
        headers: _authHeaders(),
        body: jsonEncode({
          'client_id': clientId,
          'title': title,
          'amount': amount,
          'is_income': isIncome,
          if (category != null && category.trim().isNotEmpty) 'category': category.trim(),
          if (description != null && description.trim().isNotEmpty) 'description': description.trim(),
          'is_gross': isGross,
          if (vatRate != null && vatRate.trim().isNotEmpty) 'vat_rate': vatRate.trim(),
          'entry_date': entryDate.toIso8601String(),
          'month': month ?? entryDate.month,
          'year': year ?? entryDate.year,
          if (receiptDocumentId != null && receiptDocumentId.trim().isNotEmpty)
            'receipt_document_id': receiptDocumentId.trim(),
          if (receiptFilename != null && receiptFilename.trim().isNotEmpty)
            'receipt_filename': receiptFilename.trim(),
        }),
      );
      final ok = res.statusCode == 201 || res.statusCode == 200;
      dynamic decoded;
      try {
        decoded = jsonDecode(res.body);
      } catch (_) {
        decoded = null;
      }
      if (!ok) {
        final serverErr = decoded is Map && decoded['error'] != null
            ? decoded['error'].toString()
            : 'Server returned HTTP ${res.statusCode}';
        return {'success': false, 'httpStatus': res.statusCode, 'error': serverErr};
      }
      return {
        'success': true,
        'entry': decoded is Map && decoded['entry'] is Map
            ? Map<String, dynamic>.from(decoded['entry'])
            : null,
        'error': null,
      };
    } catch (e) {
      return {'success': false, 'error': 'Connection error: $e'};
    }
  }

  static Future<bool> deleteCashEntry(
    String entryId, {
    String? clientId,
  }) async {
    try {
      final uri = (clientId != null && clientId.isNotEmpty)
          ? Uri.parse(
              '$baseUrl/cash-entries/${Uri.encodeComponent(entryId)}?client_id=${Uri.encodeComponent(clientId)}',
            )
          : Uri.parse(
              '$baseUrl/cash-entries/${Uri.encodeComponent(entryId)}',
            );
      final res = await _delete(uri, headers: _authHeaders());
      return res.statusCode == 200;
    } catch (_) {
      return false;
    }
  }

  static Future<Map<String, dynamic>> fetchCashBookAgendaPreview({
    required String clientId,
    required int month,
    required int year,
    double openingBalance = 500.0,
  }) async {
    try {
      final uri = Uri.parse('$baseUrl/cash-entries/export-agenda').replace(
        queryParameters: {
          'client_id': clientId,
          'month': month.toString(),
          'year': year.toString(),
          'opening_balance': openingBalance.toStringAsFixed(2),
          'format': 'json',
        },
      );
      final res = await _get(
        uri,
        headers: _authHeaders(),
        timeout: const Duration(seconds: 20),
      );
      dynamic decoded;
      try {
        decoded = jsonDecode(res.body);
      } catch (_) {
        decoded = null;
      }
      if (res.statusCode == 200 && decoded is Map) {
        return Map<String, dynamic>.from(decoded);
      }
      return {
        'success': false,
        'httpStatus': res.statusCode,
        'error': decoded is Map && decoded['error'] != null
            ? decoded['error'].toString()
            : 'Server returned HTTP ${res.statusCode}',
      };
    } catch (e) {
      return {'success': false, 'error': 'Connection error: $e'};
    }
  }

  static Future<Map<String, dynamic>> submitCashBookMonth({
    required String clientId,
    required int month,
    required int year,
    double openingBalance = 500.0,
  }) async {
    try {
      final res = await _post(
        Uri.parse('$baseUrl/cash-entries/submit-month'),
        headers: _authHeaders(),
        body: jsonEncode({
          'client_id': clientId,
          'month': month,
          'year': year,
          'opening_balance': openingBalance,
        }),
        timeout: const Duration(seconds: 25),
      );
      dynamic decoded;
      try {
        decoded = jsonDecode(res.body);
      } catch (_) {
        decoded = null;
      }
      final ok = res.statusCode == 200 || res.statusCode == 201;
      if (ok && decoded is Map) {
        return Map<String, dynamic>.from(decoded);
      }
      return {
        'success': false,
        'httpStatus': res.statusCode,
        'error': decoded is Map && decoded['error'] != null
            ? decoded['error'].toString()
            : 'Server returned HTTP ${res.statusCode}',
      };
    } catch (e) {
      return {'success': false, 'error': 'Connection error: $e'};
    }
  }

  static Future<Map<String, dynamic>?> fetchCashMonthSummary({
    required String clientId,
    required int month,
    required int year,
  }) async {
    try {
      final uri = Uri.parse('$baseUrl/cash-entries/summary').replace(
        queryParameters: {
          'client_id': clientId,
          'month': month.toString(),
          'year': year.toString(),
        },
      );
      final res = await _get(
        uri,
        headers: _authHeaders(),
        timeout: const Duration(seconds: 12),
      );
      if (res.statusCode == 200) {
        final decoded = jsonDecode(res.body);
        if (decoded is Map) {
          return Map<String, dynamic>.from(decoded);
        }
      }
    } catch (_) {}
    return null;
  }

  static Future<Map<String, dynamic>> updateCashOpeningBalance({
    required String clientId,
    required int month,
    required int year,
    required double openingBalance,
  }) async {
    try {
      final res = await _put(
        Uri.parse('$baseUrl/cash-entries/opening-balance'),
        headers: _authHeaders(),
        body: jsonEncode({
          'client_id': clientId,
          'month': month,
          'year': year,
          'opening_balance': openingBalance,
        }),
      );
      final decoded = jsonDecode(res.body);
      final ok = res.statusCode == 200 && decoded is Map && decoded['success'] == true;
      return {
        'success': ok,
        if (decoded is Map) ...Map<String, dynamic>.from(decoded),
      };
    } catch (e) {
      return {'success': false, 'error': 'Connection error: $e'};
    }
  }

  static Future<Map<String, dynamic>> importMonthCashPdf({
    required String clientId,
    required List<int> bytes,
    required String filename,
    int? month,
    int? year,
    double? openingBalance,
  }) async {
    try {
      final request = http.MultipartRequest(
        'POST',
        Uri.parse('$baseUrl/cash-entries/import-month-pdf'),
      );
      request.headers.addAll(_authHeaders(jsonContent: false));
      request.fields['client_id'] = clientId;
      if (month != null) request.fields['month'] = month.toString();
      if (year != null) request.fields['year'] = year.toString();
      if (openingBalance != null) {
        request.fields['opening_balance'] = openingBalance.toStringAsFixed(2);
      }
      request.files.add(
        http.MultipartFile.fromBytes('file', bytes, filename: filename),
      );
      final response = await _sendMultipart(
        request,
        timeout: const Duration(minutes: 5),
      );
      final decoded = jsonDecode(response.body);
      final ok = (response.statusCode == 200 || response.statusCode == 201) &&
          decoded is Map &&
          decoded['success'] == true;
      return {
        'success': ok,
        if (decoded is Map) ...Map<String, dynamic>.from(decoded),
        if (!ok && (decoded is! Map || decoded['error'] == null))
          'error': 'Server HTTP ${response.statusCode}',
      };
    } catch (e) {
      return {'success': false, 'error': 'PDF import error: $e'};
    }
  }

  static Future<Map<String, dynamic>> scanCashReceiptOrPage({
    required String clientId,
    required List<int> bytes,
    required String filename,
  }) async {
    try {
      final request = http.MultipartRequest(
        'POST',
        Uri.parse('$baseUrl/cash-entries/scan-receipt'),
      );
      request.headers.addAll(_authHeaders(jsonContent: false));
      request.fields['client_id'] = clientId;
      request.files.add(
        http.MultipartFile.fromBytes('file', bytes, filename: filename),
      );
      final response = await _sendMultipart(
        request,
        timeout: const Duration(seconds: 90),
      );
      final decoded = jsonDecode(response.body);
      final ok = (response.statusCode == 200 || response.statusCode == 201) &&
          decoded is Map &&
          decoded['success'] == true;
      return {
        'success': ok,
        if (decoded is Map) ...Map<String, dynamic>.from(decoded),
      };
    } catch (e) {
      return {'success': false, 'error': 'Scan error: $e'};
    }
  }

  // ---------------------------------------------------------------------------
  // 5D. COMPANY MASTER DATA (STAMMDATEN)
  // ---------------------------------------------------------------------------
  static Future<CompanyMasterData?> fetchCompanyMasterData({
    String? clientId,
  }) async {
    try {
      final effectiveClientId = clientId ?? AuthService.instance.currentUser?.id;
      final uri = (effectiveClientId != null && effectiveClientId.isNotEmpty)
          ? Uri.parse(
              '$baseUrl/master-data?client_id=${Uri.encodeComponent(effectiveClientId)}',
            )
          : Uri.parse('$baseUrl/master-data');
      final res = await _get(
        uri,
        headers: _authHeaders(),
        timeout: const Duration(seconds: 15),
      );
      if (res.statusCode == 200) {
        final decoded = jsonDecode(res.body);
        if (decoded is Map && decoded['masterData'] is Map) {
          return CompanyMasterData.fromJson(
            Map<String, dynamic>.from(decoded['masterData']),
          );
        }
      }
    } catch (_) {}
    return null;
  }

  static Future<Map<String, dynamic>> saveCompanyMasterDataDraft(
    CompanyMasterData data,
  ) async {
    try {
      final res = await _put(
        Uri.parse('$baseUrl/master-data/draft'),
        headers: _authHeaders(),
        body: jsonEncode(data.toJson()),
        timeout: const Duration(seconds: 20),
      );
      dynamic decoded;
      try {
        decoded = jsonDecode(res.body);
      } catch (_) {
        decoded = null;
      }
      final ok = (res.statusCode == 200 || res.statusCode == 201) &&
          decoded is Map &&
          decoded['success'] == true;
      return {
        'success': ok,
        'masterData': ok && decoded['masterData'] is Map
            ? CompanyMasterData.fromJson(
                Map<String, dynamic>.from(decoded['masterData']),
              )
            : null,
        'error': ok
            ? null
            : (decoded is Map && decoded['error'] != null
                ? decoded['error'].toString()
                : 'Server returned HTTP ${res.statusCode}'),
      };
    } catch (e) {
      return {'success': false, 'error': 'Connection error: $e'};
    }
  }

  static Future<Map<String, dynamic>> submitCompanyMasterData(
    CompanyMasterData data,
  ) async {
    try {
      final res = await _post(
        Uri.parse('$baseUrl/master-data/submit'),
        headers: _authHeaders(),
        body: jsonEncode(data.toJson()),
        timeout: const Duration(seconds: 25),
      );
      dynamic decoded;
      try {
        decoded = jsonDecode(res.body);
      } catch (_) {
        decoded = null;
      }
      final ok = (res.statusCode == 200 || res.statusCode == 201) &&
          decoded is Map &&
          decoded['success'] == true;
      return {
        'success': ok,
        'masterData': decoded is Map && decoded['masterData'] is Map
            ? CompanyMasterData.fromJson(
                Map<String, dynamic>.from(decoded['masterData']),
              )
            : null,
        'missingRequiredKeys': decoded is Map && decoded['missingRequiredKeys'] is List
            ? List<String>.from(
                (decoded['missingRequiredKeys'] as List).map((e) => e.toString()),
              )
            : <String>[],
        'error': ok
            ? null
            : (decoded is Map && decoded['error'] != null
                ? decoded['error'].toString()
                : 'Server returned HTTP ${res.statusCode}'),
      };
    } catch (e) {
      return {'success': false, 'error': 'Connection error: $e'};
    }
  }

  static Future<Map<String, dynamic>> uploadMasterDataItem({
    required String clientId,
    required String itemKey,
    required List<int> bytes,
    required String filename,
    String? notes,
  }) async {
    try {
      final request = http.MultipartRequest(
        'POST',
        Uri.parse('$baseUrl/master-data/upload-item'),
      );
      request.headers.addAll(_authHeaders(jsonContent: false));
      request.fields['client_id'] = clientId;
      request.fields['item_key'] = itemKey;
      if (notes != null && notes.trim().isNotEmpty) {
        request.fields['notes'] = notes.trim();
      }
      request.files.add(
        http.MultipartFile.fromBytes('file', bytes, filename: filename),
      );

      final response = await _sendMultipart(
        request,
        timeout: const Duration(seconds: 90),
      );
      dynamic decoded;
      try {
        decoded = jsonDecode(response.body);
      } catch (_) {
        decoded = null;
      }
      final ok = (response.statusCode == 200 || response.statusCode == 201) &&
          decoded is Map &&
          decoded['success'] == true;
      return {
        'success': ok,
        'masterData': ok && decoded['masterData'] is Map
            ? CompanyMasterData.fromJson(
                Map<String, dynamic>.from(decoded['masterData']),
              )
            : null,
        'extracted': decoded is Map && decoded['extracted'] is Map
            ? Map<String, String>.from(
                (decoded['extracted'] as Map).map(
                  (k, v) => MapEntry(k.toString(), v?.toString() ?? ''),
                ),
              )
            : <String, String>{},
        'document': ok && decoded['document'] is Map<String, dynamic>
            ? DocumentItem.fromJson(decoded['document'])
            : null,
        'error': ok
            ? null
            : (decoded is Map && decoded['error'] != null
                ? decoded['error'].toString()
                : 'Upload failed (HTTP ${response.statusCode})'),
      };
    } catch (e) {
      return {'success': false, 'error': 'Upload error: $e'};
    }
  }

  static Future<Map<String, dynamic>> removeMasterDataItem({
    required String clientId,
    required String itemKey,
  }) async {
    try {
      final res = await _delete(
        Uri.parse(
          '$baseUrl/master-data/item/${Uri.encodeComponent(itemKey)}?client_id=${Uri.encodeComponent(clientId)}',
        ),
        headers: _authHeaders(),
      );
      dynamic decoded;
      try {
        decoded = jsonDecode(res.body);
      } catch (_) {
        decoded = null;
      }
      final ok = res.statusCode == 200 && decoded is Map && decoded['success'] == true;
      return {
        'success': ok,
        'masterData': ok && decoded['masterData'] is Map
            ? CompanyMasterData.fromJson(
                Map<String, dynamic>.from(decoded['masterData']),
              )
            : null,
        'error': ok
            ? null
            : (decoded is Map && decoded['error'] != null
                ? decoded['error'].toString()
                : 'Delete failed (HTTP ${res.statusCode})'),
      };
    } catch (e) {
      return {'success': false, 'error': 'Connection error: $e'};
    }
  }

  static Future<Map<String, dynamic>> signMasterDataPoa({
    required String clientId,
    required String signatureData,
    String? signerName,
  }) async {
    try {
      final res = await _post(
        Uri.parse('$baseUrl/master-data/sign-poa'),
        headers: _authHeaders(),
        body: jsonEncode({
          'client_id': clientId,
          'signature_data': signatureData,
          if (signerName != null && signerName.trim().isNotEmpty)
            'signer_name': signerName.trim(),
        }),
        timeout: const Duration(seconds: 20),
      );
      dynamic decoded;
      try {
        decoded = jsonDecode(res.body);
      } catch (_) {
        decoded = null;
      }
      final ok = res.statusCode == 200 && decoded is Map && decoded['success'] == true;
      return {
        'success': ok,
        'masterData': ok && decoded['masterData'] is Map
            ? CompanyMasterData.fromJson(
                Map<String, dynamic>.from(decoded['masterData']),
              )
            : null,
        'error': ok
            ? null
            : (decoded is Map && decoded['error'] != null
                ? decoded['error'].toString()
                : 'Signature save failed (HTTP ${res.statusCode})'),
      };
    } catch (e) {
      return {'success': false, 'error': 'Connection error: $e'};
    }
  }

  // ---------------------------------------------------------------------------
  // 6. STORAGE / VAULT TREE
  // ---------------------------------------------------------------------------
  static Future<Map<String, dynamic>?> fetchClientFolderTree(String clientId) async {
    try {
      final res = await _get(
        Uri.parse('$baseUrl/storage/clients/${Uri.encodeComponent(clientId)}/tree'),
        headers: _authHeaders(),
        timeout: const Duration(seconds: 12),
      );
      if (res.statusCode == 200) {
        return Map<String, dynamic>.from(jsonDecode(res.body));
      }
    } catch (_) {}
    return null;
  }

  // ---------------------------------------------------------------------------
  // HELPERS & FALLBACKS
  // ---------------------------------------------------------------------------
  static String _formatDate(String raw) {
    try {
      final dt = DateTime.parse(raw);
      return '${dt.day.toString().padLeft(2, '0')}.${dt.month.toString().padLeft(2, '0')}.${dt.year}';
    } catch (_) {
      return raw;
    }
  }

  static List<TodoTask> getDemoTodos() => [];
  static List<MissingDocumentAlert> getDemoMissingDocs() => [];
  static List<PayrollEmployee> getDemoEmployees() => [];
}
