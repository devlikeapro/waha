import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { parseGowsStatusPrivacy } from '@waha/core/engines/gows/statusprivacy';
import { StatusPrivacy } from '@waha/structures/status.dto';
import Ajv from 'ajv';

@Controller('probe')
class ProbeController {
  @Get()
  @ApiOkResponse({ type: StatusPrivacy })
  get(): StatusPrivacy {
    return null;
  }
}

describe('StatusPrivacy OpenAPI schema', () => {
  let schema: any;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ProbeController],
    }).compile();
    const app = module.createNestApplication();
    const config = new DocumentBuilder().build();
    const document = SwaggerModule.createDocument(app, config);
    schema = document.components.schemas.StatusPrivacy;
    await app.close();
  });

  it.each(['contacts', 'blacklist', 'whitelist', 'something_new'])(
    'accepts a "%s" response from the parser',
    (type) => {
      const validate = new Ajv({ strict: false }).compile(schema);
      const response = parseGowsStatusPrivacy([
        { Type: type, IsDefault: true },
      ]);
      validate(response);
      expect(validate.errors).toBeNull();
    },
  );
});
