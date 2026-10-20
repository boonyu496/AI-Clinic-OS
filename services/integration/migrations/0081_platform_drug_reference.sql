-- Platform drug identity is stored once. Clinic calls and clinic regimens are separate.
-- This table has no patient, prescription, stock, tenant, or clinic owner column.
CREATE TABLE platform_drug_reference (
  reference_id text PRIMARY KEY,
  approval_number text NOT NULL UNIQUE,
  generic_name text NOT NULL,
  dosage_form text NOT NULL,
  strength text NOT NULL,
  manufacturer text NOT NULL,
  content_sha256 text NULL CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[a-f0-9]{64}$')
);
CREATE TABLE platform_drug_reference_read (
  id uuid PRIMARY KEY,
  reference_id text NOT NULL REFERENCES platform_drug_reference(reference_id),
  tenant_id text NOT NULL,
  clinic_id text NOT NULL,
  practitioner_id text NOT NULL,
  encounter_id text NOT NULL,
  read_at timestamptz NOT NULL
);
CREATE TABLE clinic_drug_regimen_overlay (
  overlay_id text PRIMARY KEY,
  reference_id text NOT NULL REFERENCES platform_drug_reference(reference_id),
  tenant_id text NOT NULL,
  clinic_id text NOT NULL,
  indication text NOT NULL,
  dose text NOT NULL,
  route text NOT NULL,
  UNIQUE (tenant_id, clinic_id, reference_id)
);
CREATE FUNCTION guard_platform_drug_reference_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'PLATFORM_DRUG_REFERENCE_IMMUTABLE'; END $$;
CREATE TRIGGER platform_drug_reference_immutable BEFORE UPDATE OR DELETE ON platform_drug_reference
FOR EACH ROW EXECUTE FUNCTION guard_platform_drug_reference_immutable();
CREATE TRIGGER platform_drug_reference_read_append_only BEFORE UPDATE OR DELETE ON platform_drug_reference_read
FOR EACH ROW EXECUTE FUNCTION guard_platform_drug_reference_immutable();
INSERT INTO platform_drug_reference (
  reference_id, approval_number, generic_name, dosage_form, strength, manufacturer, content_sha256
) VALUES
  ('DRAFT-E5FC93C49CED', '国药准字Z51020005', '肤痒颗粒（济良方）', '颗粒剂', '9g*6袋', '四川鑫达康药业有限公司', NULL),
  ('DRAFT-BB2484695725', '国药准字Z53021692', '复方黄连素片', '片剂', '30mg*100片', '云南明镜亨利制药有限公司', NULL),
  ('DRAFT-8F9E01AB6574', '国药准字H33020184', '谷维素片', '片剂', '10mg*100片/瓶/盒', '浙江昂利康制药股份有限公司', NULL),
  ('DRAFT-D8095EAD1699', '国药准字H50020726', '阿莫西林胶囊', '胶囊剂', '0.25g*10粒/板*5板/盒', '重庆科瑞制药（集团）有限公司', NULL),
  ('DRAFT-BB9DDAAF0293', '国药准字H20052564', '甲钴胺片', '片剂', '0.5mg*10片*2板', '江苏迪赛诺制药有限公司', NULL),
  ('DRAFT-2CC73AD22B1E', '国药准字H20073981', '奥美拉唑肠溶胶囊（OTC）', '胶囊剂', '20mg*28粒/瓶/盒', '山东益健药业有限公司', NULL),
  ('DRAFT-FEE5A1751DD7', '国药准字H20249286', '达格列净片', '片剂', '10mg*10片/板*3板/盒（薄膜衣片）', '北京京丰制药集团有限公司', NULL),
  ('DRAFT-EEE4774F338B', '国药准字H19999132', '辅酶Q10胶囊', '胶囊剂', '10mg*60粒', '上海上药信谊药厂有限公司', NULL),
  ('DRAFT-C447C755F119', '国药准字H44023933', '鱼石脂软膏', '软膏剂', '20g', '广东恒健制药有限公司', NULL),
  ('DRAFT-6354A30D5F2A', '国药准字H51023458', '氯芬黄敏片(感冒通片)', '片剂', '24片*25板纸盒', '四川依科制药有限公司', NULL),
  ('DRAFT-0EEFBD0992A3', '国药准字H50020890', '四环素片', '片剂', '0.25g*100片/瓶(糖衣片)', '重庆迪康长江制药有限公司', NULL),
  ('DRAFT-EB8193BA2136', '国药准字Z51021898', '石淋通颗粒（康乐赞）', '颗粒剂', '15g/袋*11袋/盒', '四川依科制药有限公司', NULL),
  ('DRAFT-AEFD52C66216', '国药准字H20213029', '他达拉非片（爱在侣途）', '片剂', '20mg*6片/板*1板/盒(薄膜衣片）', '广州朗圣药业有限公司', NULL),
  ('DRAFT-A4996F90E0C5', '国药准字H51020298', '双氯芬酸钠肠溶片', '片剂', '25mg*100片/瓶', '四川依科制药有限公司', NULL),
  ('DRAFT-6B9D6D7C147E', '国药准字H41024618', '醋酸氟轻松冰片乳膏(复方醋酸氟轻松软膏)', '乳膏剂', '10g', '河南大新药业有限公司', NULL),
  ('DRAFT-340C780E9DB8', '国药准字H20183294', '莫匹罗星软膏', '软膏剂', '5g(2%)', '广东恒健制药有限公司', NULL),
  ('DRAFT-1E4A93A14690', '国药准字S20020019', '卡介菌多糖核酸注射液', '注射剂', '1ml*6支', '湖南斯奇生物制药有限公司', NULL),
  ('DRAFT-F3CF1ACB7D96', '国药准字H35021283', '曲咪新乳膏', '乳膏剂', '10g/支/盒', '福建太平洋制药有限公司', NULL),
  ('DRAFT-488B659E37C7', '国药准字H50021960', '复方氨林巴比妥注射液', '注射剂', '2ml*10支', '西南药业股份有限公司', NULL),
  ('DRAFT-F2D53EF7422F', '国药准字H20058619', '注射用氨曲南', '注射用', '1g*10支', '重庆圣华曦药业股份有限公司', NULL),
  ('DRAFT-EFF584111D44', '国药准字H20153105', '盐酸氨溴索口服溶液', '口服溶液剂', '10ml：30mg/支*10支/盒', '岳阳新华达制药有限公司', NULL),
  ('DRAFT-5F108B60858E', '国药准字H20020174', '氯雷他定片(百为坦)', '片剂', '10mg*10片/盒', '三门峡赛诺维制药有限公司', NULL),
  ('DRAFT-81005944F111', '国药准字H53020638', '地塞米松磷酸钠注射液', '注射剂', '1ml:5mg*10支', '辰欣药业股份有限公司', NULL),
  ('DRAFT-1CB6ABA1504F', '国药准字H20103528', '盐酸特比萘芬乳膏', '乳膏剂', '20g/支/盒(1%)', '北京京丰制药（河北）有限公司', NULL),
  ('DRAFT-C5030101A311', '赣卫消证字（2023）第C1014号', '克多邦®高锰酸钾消毒片', '消毒片', '0.2g/片*24片/盒', '江西樟都药业有限公司', NULL),
  ('DRAFT-F00DDAE750D1', '国药准字H20193360', '阿卡波糖片（万瑞平）', '片剂', '50mg*30片', '北京福元医药股份有限公司', NULL),
  ('DRAFT-CB4DA6313E34', '国药准字H20223706', '吸入用异丙托溴铵溶液', '吸入用溶液剂', '2ml:0.5mg*10支/盒（玻璃安瓿）', '石家庄四药有限公司', NULL),
  ('DRAFT-A1CE6700DAAD', '国药准字H20046090', '维生素C注射液', '注射剂', '5ml:1g*5支', '辰欣药业股份有限公司', NULL),
  ('DRAFT-1A08DA1997D3', '国药准字H19993512', '利巴韦林注射液', '注射剂', '1ml:0.1g*10支/盒', '辰欣药业股份有限公司', NULL),
  ('DRAFT-5550114C4A0F', '国药准字H53021604', '曲安奈德注射液（SC）', '注射剂', '1ml:40mg/瓶', '昆明积大制药股份有限公司', NULL),
  ('DRAFT-AAC020858D63', '国药准字H20213089', '吸入用复方异丙托溴铵溶液', '吸入用溶液剂', '2.5ml*10支', '四川普锐特药业有限公司', NULL);
