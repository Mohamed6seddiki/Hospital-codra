/**
 * OpenAPI 3.0 specification for the Hospital Node REST API.
 * Served at /api/docs via swagger-ui-express.
 */
const spec = {
  openapi: '3.0.3',
  info: {
    title: 'Resilient Hospital Node API',
    version: '1.0.0',
    description: 'Single-hospital, tamper-evident, offline-capable clinical system. DevFest Algiers 2026.',
  },
  servers: [{ url: '/api/v1' }],
  components: {
    securitySchemes: {
      BearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      LoginRequest: {
        type: 'object',
        required: ['username', 'password'],
        properties: {
          username: { type: 'string' },
          password: { type: 'string' },
        },
      },
      LoginResponse: {
        type: 'object',
        properties: {
          token: { type: 'string' },
          role: { type: 'string' },
          department: { type: 'string', nullable: true },
        },
      },
      HealthResponse: {
        type: 'object',
        properties: {
          modules: { type: 'object', additionalProperties: { type: 'object', properties: { enabled: { type: 'boolean' } } } },
          queue_depths: { type: 'object', additionalProperties: { type: 'integer' } },
          chain_status: {
            type: 'object',
            properties: {
              local_verified: { type: 'boolean' },
              share_verified: { type: 'boolean' },
            },
          },
          read_only: { type: 'boolean' },
        },
      },
      CreatePatientRequest: {
        type: 'object',
        required: ['mrn'],
        properties: {
          mrn: { type: 'string' },
          sex: { type: 'string', enum: ['male', 'female', 'other', 'unknown'], default: 'unknown' },
          birth_date: { type: 'string', nullable: true },
          national_id: { type: 'string', nullable: true },
          is_temporary: { type: 'boolean', default: false },
          notes: { type: 'string' },
        },
      },
      PatientResponse: {
        type: 'object',
        properties: {
          patient_id: { type: 'string' },
          mrn: { type: 'string' },
          sex: { type: 'string' },
          birth_date: { type: 'string', nullable: true },
          national_id: { type: 'string', nullable: true },
          is_temporary: { type: 'boolean' },
        },
      },
      ResolveIdentityRequest: {
        type: 'object',
        required: ['resolution'],
        properties: {
          resolution: { type: 'string', enum: ['confirmed', 'disputed'] },
          note: { type: 'string' },
        },
      },
      CreateEncounterRequest: {
        type: 'object',
        required: ['patient_id', 'ward_id', 'attending_id'],
        properties: {
          patient_id: { type: 'string' },
          ward_id: { type: 'string' },
          attending_id: { type: 'string' },
        },
      },
      UpdateBedRequest: {
        type: 'object',
        required: ['status'],
        properties: {
          status: { type: 'string', enum: ['free', 'occupied', 'cleaning', 'blocked'] },
          encounter_id: { type: 'string', nullable: true },
        },
      },
      CreateReferralRequest: {
        type: 'object',
        required: ['patient_id', 'target_org_id'],
        properties: {
          patient_id: { type: 'string' },
          target_org_id: { type: 'string' },
          attached_result_ids: { type: 'array', items: { type: 'string' }, default: [] },
          summary: { type: 'string' },
        },
      },
      CreateLabOrderRequest: {
        type: 'object',
        required: ['patient_id', 'test_codes'],
        properties: {
          patient_id: { type: 'string' },
          encounter_id: { type: 'string', nullable: true },
          test_codes: { type: 'array', items: { type: 'string' }, minItems: 1 },
          priority: { type: 'string', enum: ['routine', 'urgent', 'stat'], default: 'routine' },
        },
      },
      SubmitLabResultRequest: {
        type: 'object',
        required: ['order_id', 'values_json'],
        properties: {
          order_id: { type: 'string' },
          values_json: { type: 'string' },
        },
      },
      VerifyLabResultRequest: {
        type: 'object',
        required: ['verifier_id'],
        properties: {
          verifier_id: { type: 'string' },
        },
      },
      CreateMedRequest: {
        type: 'object',
        required: ['patient_id', 'medication_code', 'dosage'],
        properties: {
          patient_id: { type: 'string' },
          medication_code: { type: 'string' },
          dosage: { type: 'string' },
        },
      },
      DispenseMedRequest: {
        type: 'object',
        required: ['med_request_id', 'dispensed_by'],
        properties: {
          med_request_id: { type: 'string' },
          dispensed_by: { type: 'string' },
        },
      },
      CreateRadiologyOrderRequest: {
        type: 'object',
        required: ['patient_id', 'modality', 'scheduled_at'],
        properties: {
          patient_id: { type: 'string' },
          modality: { type: 'string' },
          scheduled_at: { type: 'string', format: 'date-time' },
        },
      },
      SubmitRadiologyReportRequest: {
        type: 'object',
        required: ['procedure_id', 'report_summary'],
        properties: {
          procedure_id: { type: 'string' },
          report_summary: { type: 'string' },
        },
      },
      CreateSurgeryScheduleRequest: {
        type: 'object',
        required: ['patient_id', 'room', 'scheduled_at'],
        properties: {
          patient_id: { type: 'string' },
          room: { type: 'string' },
          scheduled_at: { type: 'string', format: 'date-time' },
        },
      },
      SurgeryHandoverRequest: {
        type: 'object',
        required: ['procedure_id', 'readiness_checklist_json', 'post_op_notes'],
        properties: {
          procedure_id: { type: 'string' },
          readiness_checklist_json: { type: 'string' },
          post_op_notes: { type: 'string' },
        },
      },
      EmergencyIntakeRequest: {
        type: 'object',
        required: ['sex', 'triage_level'],
        properties: {
          sex: { type: 'string', enum: ['male', 'female', 'unknown'] },
          approx_age_or_notes: { type: 'string' },
          triage_level: { type: 'string', enum: ['red', 'yellow', 'green'] },
        },
      },
      LinkIdentityRequest: {
        type: 'object',
        required: ['emergency_patient_id', 'national_id'],
        properties: {
          emergency_patient_id: { type: 'string' },
          national_id: { type: 'string' },
        },
      },
      ToggleModuleRequest: {
        type: 'object',
        required: ['enabled'],
        properties: {
          enabled: { type: 'boolean' },
        },
      },
      BreakGlassRequest: {
        type: 'object',
        required: ['patient_id', 'reason'],
        properties: {
          patient_id: { type: 'string' },
          reason: { type: 'string' },
        },
      },
    },
  },
  security: [{ BearerAuth: [] }],
  paths: {
    // --- Auth ---
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Login',
        security: [],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/LoginRequest' } } } },
        responses: {
          '200': { description: 'Success', content: { 'application/json': { schema: { $ref: '#/components/schemas/LoginResponse' } } } },
          '401': { description: 'Invalid credentials' },
        },
      },
    },

    // --- System ---
    '/system/health': {
      get: {
        tags: ['System'],
        summary: 'Health check (modules, queue depths, chain status)',
        security: [],
        responses: {
          '200': { description: 'Health status', content: { 'application/json': { schema: { $ref: '#/components/schemas/HealthResponse' } } } },
        },
      },
    },
    '/break-glass': {
      post: {
        tags: ['System'],
        summary: 'Invoke break-glass override (FR-93)',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/BreakGlassRequest' } } } },
        responses: {
          '200': { description: 'Break-glass granted' },
          '401': { description: 'Authentication required' },
          '403': { description: 'Not permitted' },
        },
      },
    },

    // --- Patients ---
    '/patients': {
      post: {
        tags: ['Patients'],
        summary: 'Register a new patient',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreatePatientRequest' } } } },
        responses: {
          '201': { description: 'Patient created', content: { 'application/json': { schema: { $ref: '#/components/schemas/PatientResponse' } } } },
          '403': { description: 'Forbidden' },
        },
      },
    },
    '/patients/search': {
      get: {
        tags: ['Patients'],
        summary: 'Search patients by MRN or name',
        parameters: [{ name: 'q', in: 'query', schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Matching patients' },
        },
      },
    },
    '/patients/{id}': {
      get: {
        tags: ['Patients'],
        summary: 'Get patient by ID',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Patient', content: { 'application/json': { schema: { $ref: '#/components/schemas/PatientResponse' } } } },
          '404': { description: 'Not found' },
        },
      },
    },

    // --- Identity ---
    '/identity-links/{id}/resolve': {
      post: {
        tags: ['Patients'],
        summary: 'Resolve identity link (FR-81)',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/ResolveIdentityRequest' } } } },
        responses: {
          '200': { description: 'Resolved' },
          '403': { description: 'Forbidden' },
        },
      },
    },

    // --- Encounters & Beds ---
    '/encounters': {
      post: {
        tags: ['Encounters'],
        summary: 'Admit patient (creates encounter + assigns bed)',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateEncounterRequest' } } } },
        responses: {
          '201': { description: 'Encounter created' },
          '403': { description: 'Forbidden' },
        },
      },
    },
    '/beds/{id}': {
      patch: {
        tags: ['Encounters'],
        summary: 'Update bed status',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/UpdateBedRequest' } } } },
        responses: {
          '200': { description: 'Bed updated' },
          '403': { description: 'Forbidden' },
        },
      },
    },

    // --- Referrals ---
    '/referrals': {
      post: {
        tags: ['Referrals'],
        summary: 'Create referral packet (SHARE chain)',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateReferralRequest' } } } },
        responses: {
          '201': { description: 'Referral created' },
          '403': { description: 'Forbidden' },
        },
      },
    },
    '/referrals/{id}/summary': {
      get: {
        tags: ['Referrals'],
        summary: 'Get printable transfer summary',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Transfer summary' },
          '404': { description: 'Not found' },
        },
      },
    },

    // --- Lab ---
    '/lab/orders': {
      post: {
        tags: ['Laboratory'],
        summary: 'Create lab order',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateLabOrderRequest' } } } },
        responses: {
          '201': { description: 'Order created' },
          '403': { description: 'Forbidden' },
        },
      },
    },
    '/lab/orders/{id}/specimen': {
      patch: {
        tags: ['Laboratory'],
        summary: 'Update specimen status',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  status: { type: 'string', enum: ['collected', 'processed'] },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Specimen updated' },
        },
      },
    },
    '/lab/results': {
      post: {
        tags: ['Laboratory'],
        summary: 'Submit lab result',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/SubmitLabResultRequest' } } } },
        responses: {
          '201': { description: 'Result submitted' },
          '403': { description: 'Forbidden' },
        },
      },
    },
    '/lab/results/{id}/verify': {
      post: {
        tags: ['Laboratory'],
        summary: '2nd-person verification (FR-41)',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/VerifyLabResultRequest' } } } },
        responses: {
          '200': { description: 'Verified' },
          '403': { description: 'Forbidden or verifier === author' },
        },
      },
    },

    // --- Pharmacy ---
    '/pharmacy/requests': {
      post: {
        tags: ['Pharmacy'],
        summary: 'Create medication request',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateMedRequest' } } } },
        responses: {
          '201': { description: 'Request created' },
          '403': { description: 'Forbidden' },
        },
      },
    },
    '/pharmacy/dispense': {
      post: {
        tags: ['Pharmacy'],
        summary: 'Dispense medication (decrements stock)',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/DispenseMedRequest' } } } },
        responses: {
          '200': { description: 'Dispensed' },
          '403': { description: 'Forbidden' },
        },
      },
    },

    // --- Radiology ---
    '/radiology/orders': {
      post: {
        tags: ['Radiology'],
        summary: 'Create imaging order',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateRadiologyOrderRequest' } } } },
        responses: {
          '201': { description: 'Order created' },
          '403': { description: 'Forbidden' },
        },
      },
    },
    '/radiology/reports': {
      post: {
        tags: ['Radiology'],
        summary: 'Submit imaging report',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/SubmitRadiologyReportRequest' } } } },
        responses: {
          '201': { description: 'Report submitted' },
          '403': { description: 'Forbidden' },
        },
      },
    },

    // --- Surgery ---
    '/surgery/schedules': {
      post: {
        tags: ['Surgery'],
        summary: 'Schedule a procedure',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateSurgeryScheduleRequest' } } } },
        responses: {
          '201': { description: 'Scheduled' },
          '403': { description: 'Forbidden' },
        },
      },
    },
    '/surgery/{id}/ready': {
      post: {
        tags: ['Surgery'],
        summary: 'Mark OR as ready',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Marked ready' },
          '403': { description: 'Forbidden' },
        },
      },
    },
    '/surgery/handover': {
      post: {
        tags: ['Surgery'],
        summary: 'Post-op handover (checklist + notes)',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/SurgeryHandoverRequest' } } } },
        responses: {
          '200': { description: 'Handover recorded' },
          '403': { description: 'Forbidden' },
        },
      },
    },

    // --- Emergency ---
    '/emergency/intake': {
      post: {
        tags: ['Emergency'],
        summary: '3-field unknown patient intake (FR-30)',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/EmergencyIntakeRequest' } } } },
        responses: {
          '201': { description: 'Patient registered (temporary)' },
          '403': { description: 'Forbidden' },
        },
      },
    },
    '/emergency/{id}/link': {
      post: {
        tags: ['Emergency'],
        summary: 'Link identity post-stabilization (FR-31)',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/LinkIdentityRequest' } } } },
        responses: {
          '200': { description: 'Identity linked' },
          '403': { description: 'Forbidden' },
        },
      },
    },

    // --- Admin ---
    '/admin/modules/{name}/toggle': {
      post: {
        tags: ['Admin'],
        summary: 'Enable/disable a module (FR-13)',
        parameters: [{ name: 'name', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/ToggleModuleRequest' } } } },
        responses: {
          '200': { description: 'Module toggled' },
          '403': { description: 'Forbidden (admin only)' },
        },
      },
    },
    '/admin/modules': {
      get: {
        tags: ['Admin'],
        summary: 'List all module flags',
        responses: {
          '200': { description: 'Module flags' },
          '403': { description: 'Forbidden (admin only)' },
        },
      },
    },
    '/admin/audit': {
      get: {
        tags: ['Admin'],
        summary: 'Get audit log entries',
        responses: {
          '200': { description: 'Audit entries' },
          '403': { description: 'Forbidden (admin only)' },
        },
      },
    },
    '/admin/break-glass': {
      get: {
        tags: ['Admin'],
        summary: 'Get break-glass review queue',
        responses: {
          '200': { description: 'Break-glass entries' },
          '403': { description: 'Forbidden (admin only)' },
        },
      },
    },
    '/admin/backup': {
      post: {
        tags: ['Admin'],
        summary: 'Create encrypted backup (VACUUM INTO + AES-256-GCM)',
        responses: {
          '200': { description: 'Backup created' },
          '403': { description: 'Forbidden (admin only)' },
        },
      },
    },
  },
};

export default spec;
